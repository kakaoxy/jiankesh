"""写请求幂等中间件（032 §4.9）：同一表单单据的重试只执行一次。

- 处理带 `Idempotency-Key` 的订单写请求（仅 Bearer）与财务收付款写请求（PC 会话 Cookie；
  无 Cookie 时回退 Bearer，token 优先级与 auth 保持一致）；
- 首次请求先占位，成功（2xx/3xx）后保存响应体；重试直接回放同一响应；
- 首次请求失败（4xx/5xx）删除占位，允许用户修正后换内容重试；
- 同键并发到达时，未完成的占位返回 409「请求处理中，请稍候」。
"""

import json
import logging
import re
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.security import hash_session_token
from app.models import AuthSession, RolePermission, User, UserRole
from app.models.idempotency import IdempotencyRecord

logger = logging.getLogger(__name__)

IDEMPOTENT_WRITE_METHODS = {"POST", "PATCH", "PUT"}
IDEMPOTENT_PATH_RE = re.compile(r"^/api/v1/orders(?:/[A-Za-z0-9_-]+)*$")
# PC 财务收付款写路径：会话在 HttpOnly Cookie 中，不能沿用仅 Bearer 的判断。
IDEMPOTENT_FINANCE_PAYMENT_PATH_RE = re.compile(
    r"^/api/v1/finance/orders/\d+/(?:receipts|payments)$"
)
_HEADER = "idempotency-key"
_RETENTION_DAYS = 7
_IN_FLIGHT_TTL = timedelta(seconds=120)
_DROP_HEADERS = {"content-length", "content-encoding", "transfer-encoding", "connection"}
MSG_IN_FLIGHT = "请求处理中，请稍候再试"


def _normalize_path(path: str) -> str:
    """路径中的纯数字段按数值规范（去掉前导零），避免 `/orders/01/...` 绕过同键幂等。"""
    return "/".join(str(int(part)) if part.isdigit() else part for part in path.split("/"))


def _room_key(request: Request) -> tuple[str, str, str, str] | None:
    """返回 (token_hash, method, path, key)；不满足幂等条件返回 None。

    - `/api/v1/orders*`：保持原行为，仅认 `Authorization: Bearer`；
    - 财务收付款：有会话 Cookie 时用 Cookie token（与 auth 的 token 优先级一致），
      无 Cookie 时回退 Bearer；其他路径/无 token 返回 None。
    """
    key = request.headers.get(_HEADER, "").strip()
    if not key or request.method not in IDEMPOTENT_WRITE_METHODS or len(key) > 128:
        return None
    path = _normalize_path(request.url.path)
    is_finance_payment = IDEMPOTENT_FINANCE_PAYMENT_PATH_RE.match(path) is not None
    if not is_finance_payment and not IDEMPOTENT_PATH_RE.match(path):
        return None

    token: str | None = None
    if is_finance_payment:
        cookie_token = request.cookies.get(settings.session_cookie_name)
        if cookie_token:
            token = cookie_token
    if token is None:
        auth = request.headers.get("authorization", "").strip()
        if not auth.lower().startswith("bearer "):
            return None
        token = auth[7:].strip()
    if not token:
        return None
    return hash_session_token(token), request.method, path, key


def _session_can_replay(session, room: tuple[str, str, str, str]) -> bool:
    """回放前复核会话与权限，避免退出登录/禁用/撤权后仍回放成功响应。"""
    token_hash, _method, path, _key = room
    now = datetime.now(UTC)
    auth = session.scalar(
        select(AuthSession).where(
            AuthSession.token_hash == token_hash,
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > now,
        )
    )
    if auth is None:
        return False
    user = session.get(User, auth.user_id)
    if user is None or user.status != "active" or user.must_change_password:
        return False
    if IDEMPOTENT_FINANCE_PAYMENT_PATH_RE.match(path) is not None:
        permission = session.scalar(
            select(RolePermission.permission_key)
            .join(UserRole, UserRole.role_id == RolePermission.role_id)
            .where(
                UserRole.user_id == user.id,
                RolePermission.permission_key == "finance.order.view",
            )
            .limit(1)
        )
        if permission is None:
            return False
    return True


def _find(session, room: tuple[str, str, str, str]) -> IdempotencyRecord | None:
    token_hash, method, path, key = room
    return session.scalar(
        select(IdempotencyRecord).where(
            IdempotencyRecord.token_hash == token_hash,
            IdempotencyRecord.method == method,
            IdempotencyRecord.path == path,
            IdempotencyRecord.idem_key == key,
        )
    )


def _replay(record: IdempotencyRecord) -> Response:
    return JSONResponse(content=record.response_body or {}, status_code=record.status_code or 200)


def _conflict() -> Response:
    return JSONResponse(
        status_code=409,
        content={"code": 40934, "message": MSG_IN_FLIGHT},
    )


async def _buffered(response: Response) -> tuple[bytes, Response]:
    """读出响应体并返回一个可再次发送的 Response（保留状态码/头）。"""
    chunks: list[bytes] = []
    async for chunk in response.body_iterator:  # type: ignore[attr-defined]
        if isinstance(chunk, str):
            chunks.append(chunk.encode("utf-8"))
        else:
            chunks.append(chunk)
    body = b"".join(chunks)
    headers = {
        key: value for key, value in response.headers.items() if key.lower() not in _DROP_HEADERS
    }
    return body, Response(
        content=body,
        status_code=response.status_code,
        headers=headers,
        media_type=response.media_type,
    )


def _json_body(body: bytes) -> dict | None:
    try:
        parsed = json.loads(body.decode("utf-8")) if body else None
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return parsed if isinstance(parsed, dict) else None


class IdempotencyMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        room = _room_key(request)
        if room is None:
            return await call_next(request)

        with SessionLocal() as session:
            existing = _find(session, room)
            if existing is not None:
                if existing.status_code is not None and existing.response_body is not None:
                    if _session_can_replay(session, room):
                        return _replay(existing)
                    # 会话已失效/被禁用/强制改密/撤掉财务权限：不再回放缓存响应，
                    # 交回路由鉴权返回 401/403，避免绕过认证与权限撤销。
                    return await call_next(request)
                if existing.created_at < datetime.now(UTC) - _IN_FLIGHT_TTL:
                    # 进程崩溃/请求取消可能留下永久占位：超过租约视为失效，允许同键重新占位。
                    session.delete(existing)
                    session.commit()
                else:
                    return _conflict()
            token_hash, method, path, key = room
            record = IdempotencyRecord(
                token_hash=token_hash, method=method, path=path, idem_key=key
            )
            session.add(record)
            try:
                session.commit()
            except IntegrityError:
                # 并发重复请求：另一请求已占位或已成功。
                session.rollback()
                existing = _find(session, room)
                if existing is not None and existing.status_code is not None:
                    return _replay(existing)
                return _conflict()

        try:
            response = await call_next(request)
        except Exception:
            try:
                _forget(room)
            except Exception:  # pragma: no cover
                logger.warning("清理幂等占位失败 path=%s", request.url.path, exc_info=True)
            raise

        body, buffered = await _buffered(response)
        if response.status_code < 400:
            try:
                _save(room, response.status_code, _json_body(body))
            except Exception:  # pragma: no cover - 记录失败不能影响已成功的业务响应
                logger.warning("保存幂等响应失败 path=%s", request.url.path, exc_info=True)
        else:
            try:
                _forget(room)
            except Exception:  # pragma: no cover
                logger.warning("清理幂等占位失败 path=%s", request.url.path, exc_info=True)
        return buffered


def _save(room: tuple[str, str, str, str], status_code: int, body: dict | None) -> None:
    if body is None:
        _forget(room)
        return
    with SessionLocal() as session:
        record = _find(session, room)
        if record is None:
            return
        record.status_code = status_code
        record.response_body = body
        session.commit()


def _forget(room: tuple[str, str, str, str]) -> None:
    with SessionLocal() as session:
        token_hash, method, path, key = room
        session.execute(
            delete(IdempotencyRecord).where(
                IdempotencyRecord.token_hash == token_hash,
                IdempotencyRecord.method == method,
                IdempotencyRecord.path == path,
                IdempotencyRecord.idem_key == key,
            )
        )
        session.commit()


def purge_expired_idempotency(days: int = _RETENTION_DAYS) -> int:
    """清理过期幂等记录，返回删除条数（由每日维护调用）。"""
    cutoff = datetime.now(UTC) - timedelta(days=days)
    with SessionLocal() as session:
        result = session.execute(
            delete(IdempotencyRecord).where(IdempotencyRecord.created_at < cutoff)
        )
        session.commit()
        return result.rowcount or 0
