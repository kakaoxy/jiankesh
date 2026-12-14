"""写请求幂等中间件（032 §4.9）：同一表单单据的重试只执行一次。

- 仅处理带 `Authorization: Bearer` 与 `Idempotency-Key` 的订单写请求；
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

from app.core.db import SessionLocal
from app.core.security import hash_session_token
from app.models.idempotency import IdempotencyRecord

logger = logging.getLogger(__name__)

IDEMPOTENT_WRITE_METHODS = {"POST", "PATCH", "PUT"}
IDEMPOTENT_PATH_RE = re.compile(r"^/api/v1/orders(?:/[A-Za-z0-9_-]+)*$")
_HEADER = "idempotency-key"
_RETENTION_DAYS = 7
_DROP_HEADERS = {"content-length", "content-encoding", "transfer-encoding", "connection"}
MSG_IN_FLIGHT = "请求处理中，请稍候再试"


def _room_key(request: Request) -> tuple[str, str, str, str] | None:
    """返回 (token_hash, method, path, key)；不满足幂等条件返回 None。"""
    key = request.headers.get(_HEADER, "").strip()
    auth = request.headers.get("authorization", "").strip()
    if not key or request.method not in IDEMPOTENT_WRITE_METHODS:
        return None
    if not auth.lower().startswith("bearer "):
        return None
    path = request.url.path
    if not IDEMPOTENT_PATH_RE.match(path):
        return None
    if len(key) > 128:
        return None
    return hash_session_token(auth[7:].strip()), request.method, path, key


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
                    return _replay(existing)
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
