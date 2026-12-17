"""绑定票据与网页授权 state 的 HMAC 签名（042）。

小程序里点「开启报单提醒」拿到的票据有两个用途：
- 直接作为**服务号带参二维码的 scene_str**（≤64 位）：用户扫码关注/扫码后，
  微信把 subscribe/SCAN 事件推给 /api/v1/wechat/oa/event，凭 scene 反查是哪个员工；
- 作为 H5 绑定页（微信内置浏览器）的网页授权 state（兜底路径）。

签名取 HMAC-SHA256 前 16 字节（128 位），保证票据长度 ~43 位、稳在 scene_str 64 位内。

`kind` 前缀隔离两种用途，防止票据被拿去当 state 复用。
"""

import base64
import hashlib
import hmac
import time

from app.core.config import settings

TICKET_TTL_SECONDS = 300
STATE_TTL_SECONDS = 600

KIND_TICKET = "ticket"
KIND_STATE = "state"


class TicketError(Exception):
    """票据/state 格式、签名或时效不合法。"""


# 微信带参二维码 scene_str 上限 64 位：16 字节摘要 → 22 位 base64url，票据总长 ≤ 45。
SIGNATURE_BYTES = 16


def _sign(raw: str) -> str:
    digest = hmac.new(
        settings.auth_hmac_secret.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256
    ).digest()
    return base64.urlsafe_b64encode(digest[:SIGNATURE_BYTES]).decode("ascii").rstrip("=")


def _issue(kind: str, user_id: int, ttl_seconds: int) -> str:
    expires_at = int(time.time()) + ttl_seconds
    raw = f"{kind}.{user_id}.{expires_at}"
    return f"{raw}.{_sign(raw)}"


def _verify(kind: str, token: str) -> int:
    parts = (token or "").split(".")
    if len(parts) != 4 or parts[0] != kind:
        raise TicketError("链接格式不正确，请回到小程序重新获取")
    raw = ".".join(parts[:3])
    # 非 ASCII 字符串直接传给 compare_digest 会抛 TypeError；按 bytes 比较并判为签名失败。
    if not hmac.compare_digest(parts[3].encode("utf-8"), _sign(raw).encode("ascii")):
        raise TicketError("链接校验失败，请回到小程序重新获取")
    try:
        expires_at = int(parts[2])
        user_id = int(parts[1])
    except ValueError as exc:
        raise TicketError("链接格式不正确，请回到小程序重新获取") from exc
    if expires_at < int(time.time()):
        raise TicketError("链接已过期，请回到小程序重新获取")
    return user_id


def issue_ticket(user_id: int) -> str:
    """小程序 → H5 的一次性绑定票据（5 分钟）。"""
    return _issue(KIND_TICKET, user_id, TICKET_TTL_SECONDS)


def verify_ticket(token: str) -> int:
    return _verify(KIND_TICKET, token)


def issue_state(user_id: int) -> str:
    """网页授权 state（10 分钟）：回调时据此确定绑定到哪个员工。"""
    return _issue(KIND_STATE, user_id, STATE_TTL_SECONDS)


def verify_state(token: str) -> int:
    return _verify(KIND_STATE, token)
