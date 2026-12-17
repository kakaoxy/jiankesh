"""服务号消息推送（扫码关注 / 扫码事件 → 绑定 openid）（042）。

公众号「设置与开发 → 基本配置 → 服务器配置（消息推送）」把事件推到
`/api/v1/wechat/oa/event`：
- GET  接入校验：原样回 echostr，签名 = sha1(sort(token, timestamp, nonce))
- POST 事件：subscribe（未关注用户扫带参二维码关注，EventKey = qrscene_<scene>）、
  SCAN（已关注用户扫码，EventKey = <scene>）、unsubscribe（取关）
- 安全模式（encrypt_type=aes / msg_signature）：按 WECHAT_OA_AES_KEY 解密后再处理

公众号网页授权只能在微信内置浏览器里做（小程序 web-view 打不开 open.weixin.qq.com），
所以「扫码关注即绑定」是主路径：scene 就是绑定票据 ticket。
"""

import base64
import hashlib
import hmac
import json
import logging
import os
import struct
import time
from collections.abc import Mapping
from typing import Any
from xml.etree import ElementTree

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.errors import AppError
from app.models import UserWechatBinding
from app.services.wechat.binding import (
    bind_openid,
    record_bind_audit,
    set_subscribed,
)
from app.services.wechat.ticket import TicketError, verify_ticket

logger = logging.getLogger(__name__)

QRSCENE_PREFIX = "qrscene_"
SUBSCRIBE_EVENTS = ("subscribe", "SCAN")


class PushError(Exception):
    """消息推送签名/解密/格式不合法。"""


def verify_signature(
    signature: str, timestamp: str, nonce: str, *, encrypted: str | None = None
) -> bool:
    """sha1(sort(token, timestamp, nonce[, encrypt])) 与微信签名比对。"""
    token = settings.wechat_oa_push_token
    if not token:
        return False
    parts = [token, timestamp, nonce]
    if encrypted is not None:
        parts.append(encrypted)
    digest = hashlib.sha1("".join(sorted(parts)).encode("utf-8")).hexdigest()
    # compare_digest 对非 ASCII str 会抛 TypeError；统一按 bytes 比较，非法签名直接不匹配。
    return hmac.compare_digest(digest.encode("ascii"), (signature or "").encode("utf-8"))


def decrypt_message(encrypted: str) -> str:
    """安全模式：AES-256-CBC 解密 <Encrypt>，校验 appid，返回明文 XML。"""
    try:
        key = base64.b64decode(settings.wechat_oa_aes_key + "=")
        data = base64.b64decode(encrypted)
    except Exception as exc:  # 非法 base64
        raise PushError("消息密文或 EncodingAESKey 不合法") from exc
    if len(key) != 32 or not data:
        raise PushError("WECHAT_OA_AES_KEY 不是有效的 43 位 EncodingAESKey")
    decryptor = Cipher(algorithms.AES(key), modes.CBC(key[:16])).decryptor()
    plain = decryptor.update(data) + decryptor.finalize()
    pad = plain[-1] if plain else 0
    if pad < 1 or pad > 32:
        raise PushError("消息解密失败")
    plain = plain[:-pad]
    if len(plain) < 20:
        raise PushError("消息解密失败")
    msg_len = struct.unpack(">I", plain[16:20])[0]
    message = plain[20 : 20 + msg_len]
    appid = plain[20 + msg_len :].decode("utf-8", errors="ignore")
    if appid != settings.wechat_oa_appid:
        raise PushError("消息 AppID 不匹配")
    return message.decode("utf-8")


def parse_message(raw: bytes | str) -> dict[str, Any]:
    """XML（公众号默认）或 JSON → 平铺字典（只取一层文本字段）。"""
    text = raw.decode("utf-8", errors="replace") if isinstance(raw, bytes) else raw
    text = text.strip()
    if not text:
        raise PushError("空消息")
    if text.startswith("{"):
        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise PushError("JSON 消息不合法") from exc
        if not isinstance(data, dict):
            raise PushError("JSON 消息不合法")
        return {str(key): ("" if value is None else str(value)) for key, value in data.items()}
    try:
        root = ElementTree.fromstring(text)
    except ElementTree.ParseError as exc:
        raise PushError("XML 消息不合法") from exc
    return {child.tag: (child.text or "") for child in root}


def parse_incoming(body: bytes, params: Mapping[str, str]) -> dict[str, Any]:
    """按 query 指示的加密方式验签 + 解密 + 解析。"""
    timestamp = params.get("timestamp", "")
    nonce = params.get("nonce", "")
    msg_signature = params.get("msg_signature", "")
    if params.get("encrypt_type") == "aes" or msg_signature:
        encrypted = parse_message(body).get("Encrypt", "")
        if not encrypted or not verify_signature(
            msg_signature, timestamp, nonce, encrypted=encrypted
        ):
            raise PushError("消息签名校验失败")
        return parse_message(decrypt_message(encrypted))
    if not verify_signature(params.get("signature", ""), timestamp, nonce):
        raise PushError("签名校验失败")
    return parse_message(body)


REPLY_BIND_OK = "报单提醒已开启，有新报单会在这里通知你。"
REPLY_BIND_EXPIRED = "二维码已过期，请回到小程序「我的 → 微信提醒」重新打开二维码。"
REPLY_BIND_CONFLICT = "这个微信已绑定其他员工账号，请联系管理员处理。"


def handle_event(
    message: dict[str, Any],
    db: Session | None = None,
    *,
    request: Request | None = None,
) -> str | None:
    """处理事件；返回要在公众号会话里被动回复的文本（None 表示不回复）。

    - 扫码绑定成功（subscribe 带 scene / SCAN）→ 成功提示
    - 票据过期/非法 → 引导回小程序重新扫码
    - openid 已绑其他账号 → 冲突提示
    - 普通关注、取关、非事件消息 → 不回
    异常只留痕不上抛（微信 5 秒收不到响应会重试 3 次）。
    """
    if message.get("MsgType") != "event":
        return None
    event = message.get("Event", "")
    openid = message.get("FromUserName", "")
    if not openid:
        return None
    if db is None:
        with SessionLocal() as session:
            return _handle(session, event, openid, message, request=request)
    return _handle(db, event, openid, message, request=request)


def _handle(
    db: Session,
    event: str,
    openid: str,
    message: dict[str, Any],
    *,
    request: Request | None = None,
) -> str | None:
    try:
        if event == "unsubscribe":
            binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.openid == openid))
            if binding is not None:
                set_subscribed(db, binding, subscribed=False)
                db.commit()
            return None
        if event not in SUBSCRIBE_EVENTS:
            return None
        key = message.get("EventKey", "")
        scene = key[len(QRSCENE_PREFIX) :] if key.startswith(QRSCENE_PREFIX) else key
        if not scene:
            # 普通关注（非带参二维码）：这个 openid 若已绑过，补回关注状态。
            binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.openid == openid))
            if binding is not None:
                set_subscribed(db, binding, subscribed=True)
                db.commit()
            return None
        try:
            user_id = verify_ticket(scene)
        except TicketError:
            logger.info("服务号扫码 scene 无效或已过期：%s", scene[:20])
            return REPLY_BIND_EXPIRED
        try:
            binding = bind_openid(db, user_id=user_id, openid=openid, unionid=None)
        except (AppError, IntegrityError) as exc:
            # 仅业务冲突/唯一键并发冲突回冲突提示；数据库故障等交给外层留痕，避免误导用户。
            db.rollback()
            logger.warning("扫码绑定冲突 user_id=%s：%s", user_id, exc)
            return REPLY_BIND_CONFLICT
        set_subscribed(db, binding, subscribed=True)
        record_bind_audit(db, user_id=user_id, binding=binding, request=request)
        db.commit()
        logger.info("服务号扫码绑定成功 user_id=%s event=%s", user_id, event)
        return REPLY_BIND_OK
    except Exception as exc:  # 任何异常都不能回给微信，只留痕
        db.rollback()
        logger.warning("处理服务号推送事件失败 event=%s：%s", event, exc)
        return None


def encrypt_message(plain_xml: str) -> str:
    """安全模式被动回复加密：AES-256-CBC + PKCS7(32)，返回 base64。"""
    key = base64.b64decode(settings.wechat_oa_aes_key + "=")
    plain = plain_xml.encode("utf-8")
    raw = os.urandom(16) + struct.pack(">I", len(plain)) + plain + settings.wechat_oa_appid.encode()
    pad = 32 - len(raw) % 32
    raw += bytes([pad]) * pad
    encryptor = Cipher(algorithms.AES(key), modes.CBC(key[:16])).encryptor()
    return base64.b64encode(encryptor.update(raw) + encryptor.finalize()).decode("ascii")


def build_text_reply(message: Mapping[str, Any], text: str) -> str:
    """明文被动回复（文本消息），回给发消息的那位用户。"""
    return (
        "<xml>"
        f"<ToUserName><![CDATA[{message.get('FromUserName', '')}]]></ToUserName>"
        f"<FromUserName><![CDATA[{message.get('ToUserName', '')}]]></FromUserName>"
        f"<CreateTime>{int(time.time())}</CreateTime>"
        "<MsgType><![CDATA[text]]></MsgType>"
        f"<Content><![CDATA[{text}]]></Content>"
        "</xml>"
    )


def build_encrypted_reply(plain_xml: str, *, timestamp: str, nonce: str) -> str:
    """安全模式被动回复：把明文回复加密封装成 Encrypt/MsgSignature/TimeStamp/Nonce。"""
    encrypted = encrypt_message(plain_xml)
    signature = hashlib.sha1(
        "".join(sorted([settings.wechat_oa_push_token, timestamp, nonce, encrypted])).encode(
            "utf-8"
        )
    ).hexdigest()
    return (
        "<xml>"
        f"<Encrypt><![CDATA[{encrypted}]]></Encrypt>"
        f"<MsgSignature><![CDATA[{signature}]]></MsgSignature>"
        f"<TimeStamp>{timestamp}</TimeStamp>"
        f"<Nonce><![CDATA[{nonce}]]></Nonce>"
        "</xml>"
    )
