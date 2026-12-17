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
import struct
from collections.abc import Mapping
from typing import Any
from xml.etree import ElementTree

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.models import UserWechatBinding
from app.services.wechat.binding import bind_openid, get_binding, set_subscribed
from app.services.wechat.ticket import verify_ticket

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
    return hmac.compare_digest(digest, signature or "")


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


def handle_event(message: dict[str, Any], db: Session | None = None) -> None:
    """处理事件：扫码关注/已关注扫码 → 绑定；取关 → 标未关注。异常只留痕不上抛。"""
    if message.get("MsgType") != "event":
        return
    event = message.get("Event", "")
    openid = message.get("FromUserName", "")
    if not openid:
        return
    if db is None:
        with SessionLocal() as session:
            _handle(session, event, openid, message)
        return
    _handle(db, event, openid, message)


def _handle(db: Session, event: str, openid: str, message: dict[str, Any]) -> None:
    try:
        if event == "unsubscribe":
            binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.openid == openid))
            if binding is not None:
                set_subscribed(db, binding, subscribed=False)
                db.commit()
            return
        if event not in SUBSCRIBE_EVENTS:
            return
        key = message.get("EventKey", "")
        scene = key[len(QRSCENE_PREFIX) :] if key.startswith(QRSCENE_PREFIX) else key
        if not scene:
            # 普通关注（非带参二维码）：这个 openid 若已绑过，补回关注状态。
            binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.openid == openid))
            if binding is not None:
                set_subscribed(db, binding, subscribed=True)
                db.commit()
            return
        user_id = verify_ticket(scene)
        bind_openid(db, user_id=user_id, openid=openid, unionid=None)
        binding = get_binding(db, user_id)
        if binding is not None:
            set_subscribed(db, binding, subscribed=True)
        db.commit()
        logger.info("服务号扫码绑定成功 user_id=%s event=%s", user_id, event)
    except Exception as exc:  # 任何异常都不能回给微信，只留痕
        db.rollback()
        logger.warning("处理服务号推送事件失败 event=%s：%s", event, exc)
