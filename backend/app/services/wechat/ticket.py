"""绑定票据与网页授权 state 的 HMAC 签名（042）。

小程序里点「开启报单提醒」拿到的是一次性票据，微信 web-view 打开 H5 后凭票据换
网页授权链接，因此绑定流程不依赖 H5 端的登录态（微信内置浏览器里免登录）。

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


def _sign(raw: str) -> str:
    digest = hmac.new(
        settings.auth_hmac_secret.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256
    ).digest()
    return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


def _issue(kind: str, user_id: int, ttl_seconds: int) -> str:
    expires_at = int(time.time()) + ttl_seconds
    raw = f"{kind}.{user_id}.{expires_at}"
    return f"{raw}.{_sign(raw)}"


def _verify(kind: str, token: str) -> int:
    parts = (token or "").split(".")
    if len(parts) != 4 or parts[0] != kind:
        raise TicketError("链接格式不正确，请回到小程序重新获取")
    raw = ".".join(parts[:3])
    if not hmac.compare_digest(parts[3], _sign(raw)):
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
