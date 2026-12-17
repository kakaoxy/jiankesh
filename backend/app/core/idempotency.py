"""写请求幂等中间件（032 §4.9，049 §10.6/§10.7）：同一表单单据的重试只执行一次。

- 处理带 `Idempotency-Key` 的订单写请求（仅 Bearer）与财务收付款写请求（PC 会话 Cookie；
  无 Cookie 时回退 Bearer，token 优先级与 auth 保持一致）；
- 首次请求先占位，成功（2xx/3xx）后保存响应体与请求体指纹 `request_hash`；
- 重试按「会话 + 方法 + 路径 + key」定位占位/记录，并校验请求体指纹：
  - 同键同体：成功回放首次响应；处理中返回 409「请求处理中，请稍候再试」（40934）；
  - 同键不同体：409「幂等键已用于不同的请求内容…」（40935），不执行也不覆盖首次记录；
- 首次请求失败（4xx/5xx）删除占位，允许用户修正后换内容重试；
- 请求指纹：JSON 按 sort_keys/紧凑/UTF-8 规范化；urlencoded 按解码后的字段集合；
  multipart 按字段值与 UploadFile 文件名/声明类型/内容摘要（忽略 boundary），
  避免前端重试被误判不同体；
- 迁移 0028 之前的历史记录没有 `request_hash`：无法校验内容，fail-closed 返回 409 40935，
  既不误回放也不删除后重复执行；7 天保留期后由每日维护清理；
- `Idempotency-Key` 超过 128 字符：在幂等适用路径显式返回 422（42201，中文 + fieldErrors）；
  空 key 仍按未携带处理；恰好 128 字符允许。
- 处理中的请求持有 PostgreSQL 事务级 advisory lock；只有真正持锁的请求能回收过期占位，
  `_save/_forget` 再按占位主键 + request_hash + in-flight 围栏，旧请求不能写/删新占位或
  在租约过期后与重试并发执行。
"""

import hashlib
import json
import logging
import re
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qsl

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.datastructures import UploadFile
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.errors import error_content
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
_MAX_KEY_LENGTH = 128
_KEY_FIELD = "Idempotency-Key"
_RETENTION_DAYS = 7
_IN_FLIGHT_TTL = timedelta(seconds=120)
_DROP_HEADERS = {"content-length", "content-encoding", "transfer-encoding", "connection"}
MSG_IN_FLIGHT = "请求处理中，请稍候再试"
MSG_KEY_MISMATCH = "幂等键已用于不同的请求内容，请更换新的幂等键后重试"
MSG_KEY_LEGACY = "该幂等键的历史记录无法校验请求内容，请更换新的幂等键后重试"
MSG_KEY_TOO_LONG = "Idempotency-Key 长度不能超过 128 个字符"
_KEY_TOO_LONG_CODE = 42201
_KEY_MISMATCH_CODE = 40935
_IN_FLIGHT_CODE = 40934


def _normalize_path(path: str) -> str:
    """路径中的纯数字段按数值规范（去掉前导零），避免 `/orders/01/...` 绕过同键幂等。"""
    return "/".join(
        str(int(part)) if part.isascii() and part.isdigit() else part for part in path.split("/")
    )


def _key_too_long_response(request: Request) -> Response:
    content = error_content(
        _KEY_TOO_LONG_CODE,
        MSG_KEY_TOO_LONG,
        request,
        field_errors={_KEY_FIELD: MSG_KEY_TOO_LONG},
    )
    content["detail"] = [
        {"loc": ["header", _KEY_FIELD], "msg": MSG_KEY_TOO_LONG, "type": "value_error"}
    ]
    return JSONResponse(status_code=422, content=content)


def _room_key(
    request: Request,
) -> tuple[tuple[str, str, str, str] | None, Response | None]:
    """返回 (room, error_response)。

    room 为 None 且 error_response 为 None 表示不适用幂等（非写方法/非幂等路径/空 key/无 token）。
    - `/api/v1/orders*`：保持原行为，仅认 `Authorization: Bearer`；
    - 财务收付款：有会话 Cookie 时用 Cookie token（与 auth 的 token 优先级一致），
      无 Cookie 时回退 Bearer；
    - 幂等适用路径上的超长 key（>128）显式 422，不再静默忽略。
    """
    if request.method not in IDEMPOTENT_WRITE_METHODS:
        return None, None
    key = request.headers.get(_HEADER, "").strip()
    if not key:
        return None, None
    path = _normalize_path(request.url.path)
    is_finance_payment = IDEMPOTENT_FINANCE_PAYMENT_PATH_RE.match(path) is not None
    if not is_finance_payment and not IDEMPOTENT_PATH_RE.match(path):
        return None, None
    if len(key) > _MAX_KEY_LENGTH:
        return None, _key_too_long_response(request)

    token: str | None = None
    if is_finance_payment:
        cookie_token = request.cookies.get(settings.session_cookie_name)
        if cookie_token:
            token = cookie_token
    if token is None:
        auth = request.headers.get("authorization", "").strip()
        if not auth.lower().startswith("bearer "):
            return None, None
        token = auth[7:].strip()
    if not token:
        return None, None
    return (hash_session_token(token), request.method, path, key), None


def _hash_with_prefix(prefix: bytes, payload: bytes) -> str:
    digest = hashlib.sha256()
    digest.update(prefix)
    digest.update(payload)
    return digest.hexdigest()


def _canonical_json(body: bytes) -> bytes | None:
    """JSON 规范化：解析后按 sort_keys/紧凑分隔符/UTF-8 重新序列化。

    键序、空白、非 ASCII 是字面量还是 \\uXXXX 转义都不影响结果；非法 JSON 返回 None。
    """
    try:
        parsed = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError, RecursionError):
        return None
    try:
        return json.dumps(parsed, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode(
            "utf-8"
        )
    except (TypeError, ValueError, RecursionError):  # pragma: no cover - 解析产物总可序列化
        return None


def _canonical_form(body: bytes) -> bytes | None:
    """urlencoded 规范化：解码百分号编码/`+` 后按 (字段, 值) 排序，顺序与编码大小写不敏感。"""
    try:
        decoded = body.decode("utf-8")
        pairs = parse_qsl(decoded, keep_blank_values=True)
        pairs.sort()
        return json.dumps(pairs, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    except (UnicodeDecodeError, ValueError, RecursionError):
        return None


async def _multipart_digest(request: Request) -> str | None:
    """multipart 指纹：字段名/值 + UploadFile 文件名/声明类型/内容 SHA-256；忽略 boundary。

    解析失败返回 None（调用方回退原始字节哈希；此类请求路由同样会拒绝，不会成功落库）。
    """
    try:
        form = await request.form()
    except Exception:
        return None
    entries: list[list[str]] = []
    try:
        for name, value in form.multi_items():
            if isinstance(value, UploadFile):
                file_digest = hashlib.sha256()
                while chunk := await value.read(1024 * 1024):
                    file_digest.update(chunk)
                content_type = (value.content_type or "").split(";", 1)[0].strip().lower()
                entries.append(
                    [
                        "file",
                        name,
                        value.filename or "",
                        content_type,
                        file_digest.hexdigest(),
                    ]
                )
            else:
                entries.append(["field", name, value if isinstance(value, str) else str(value)])
    except Exception:
        return None
    finally:
        await form.close()
    entries.sort()
    canonical = json.dumps(entries, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return _hash_with_prefix(b"multipart\n", canonical)


async def _request_hash(request: Request) -> str:
    """计算请求体指纹（SHA-256 hex）。调用后请求体已缓存在 BaseHTTPMiddleware 的请求对象上。"""
    body = await request.body()
    content_type = request.headers.get("content-type", "")
    media_type = content_type.split(";", 1)[0].strip().lower()
    if media_type == "application/json" or media_type.endswith("+json"):
        canonical = _canonical_json(body)
        if canonical is not None:
            return _hash_with_prefix(b"json\n", canonical)
        return _hash_with_prefix(b"raw\n", body)
    if media_type == "application/x-www-form-urlencoded":
        canonical_form = _canonical_form(body)
        if canonical_form is not None:
            return _hash_with_prefix(b"form\n", canonical_form)
        return _hash_with_prefix(b"raw\n", body)
    if media_type == "multipart/form-data":
        multipart_digest = await _multipart_digest(request)
        if multipart_digest is not None:
            return multipart_digest
        return _hash_with_prefix(b"raw\n", body)
    return _hash_with_prefix(b"raw\n", body)


def _session_can_replay(session: Session, room: tuple[str, str, str, str]) -> bool:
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


def _find(session: Session, room: tuple[str, str, str, str]) -> IdempotencyRecord | None:
    token_hash, method, path, key = room
    return session.scalar(
        select(IdempotencyRecord).where(
            IdempotencyRecord.token_hash == token_hash,
            IdempotencyRecord.method == method,
            IdempotencyRecord.path == path,
            IdempotencyRecord.idem_key == key,
        )
    )


def _lease_key(room: tuple[str, str, str, str]) -> int:
    """把幂等房间映射为稳定的带符号 int64 advisory lock key。"""
    digest = hashlib.sha256("\x00".join(room).encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


def _acquire_lease(session: Session, room: tuple[str, str, str, str]) -> bool:
    """尝试获取当前事务级锁；锁在 session 提交/回滚/关闭前持续有效。"""
    return bool(session.scalar(select(func.pg_try_advisory_xact_lock(_lease_key(room)))))


def _replay(record: IdempotencyRecord) -> Response:
    return JSONResponse(content=record.response_body or {}, status_code=record.status_code or 200)


def _conflict(request: Request, code: int, message: str) -> Response:
    return JSONResponse(status_code=409, content=error_content(code, message, request))


def _body_conflict(request: Request, existing: IdempotencyRecord) -> Response:
    """同键但请求体指纹不一致；历史记录（无指纹）无法证明同体，同样 fail-closed。"""
    message = MSG_KEY_LEGACY if existing.request_hash is None else MSG_KEY_MISMATCH
    return _conflict(request, _KEY_MISMATCH_CODE, message)


def _completed(existing: IdempotencyRecord) -> bool:
    return existing.status_code is not None and existing.response_body is not None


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
        room, key_error = _room_key(request)
        if key_error is not None:
            return key_error
        if room is None:
            return await call_next(request)

        # 读取并缓存请求体（_CachedRequest 会把缓存重放给下游），据此计算请求体指纹；
        # 后续无论回放、交回路由鉴权还是重新执行，路由都能读到完整请求体。
        request_hash = await _request_hash(request)

        # lease_session 只持有事务级 advisory lock；state_session 负责占位/回放的短事务。
        # 进程崩溃或连接断开时锁随事务自动释放，避免“存活但慢于 TTL 的请求”被重试回收后并发执行。
        lease_session = SessionLocal()
        state_session = SessionLocal()
        try:
            lease_acquired = _acquire_lease(lease_session, room)
            existing = _find(state_session, room)
            if existing is not None:
                if _completed(existing):
                    if not _session_can_replay(state_session, room):
                        # 会话已失效/被禁用/强制改密/撤掉财务权限：不再回放缓存响应，
                        # 交回路由鉴权返回 401/403，避免绕过认证与权限撤销。
                        return await call_next(request)
                    if existing.request_hash != request_hash:
                        return _body_conflict(request, existing)
                    return _replay(existing)
                if not lease_acquired:
                    # 仍有存活请求持有锁：即使超过 TTL 也只返回处理中，不能回收后再次执行。
                    if existing.request_hash is not None and existing.request_hash != request_hash:
                        return _conflict(request, _KEY_MISMATCH_CODE, MSG_KEY_MISMATCH)
                    return _conflict(request, _IN_FLIGHT_CODE, MSG_IN_FLIGHT)
                if existing.created_at >= datetime.now(UTC) - _IN_FLIGHT_TTL:
                    if existing.request_hash is not None and existing.request_hash != request_hash:
                        return _conflict(request, _KEY_MISMATCH_CODE, MSG_KEY_MISMATCH)
                    return _conflict(request, _IN_FLIGHT_CODE, MSG_IN_FLIGHT)
                # 已获得锁且超过 TTL：原持有者已崩溃/断开，允许回收失效占位并重新执行。
                state_session.delete(existing)
                state_session.commit()
            elif not lease_acquired:
                # 另一请求已持锁但尚未提交占位：同键并发，按处理中返回。
                return _conflict(request, _IN_FLIGHT_CODE, MSG_IN_FLIGHT)

            token_hash, method, path, key = room
            record = IdempotencyRecord(
                token_hash=token_hash,
                method=method,
                path=path,
                idem_key=key,
                request_hash=request_hash,
            )
            state_session.add(record)
            try:
                state_session.flush()
                placeholder_id = record.id
                state_session.commit()
            except IntegrityError:
                # 并发重复请求：另一请求已占位或已成功。
                state_session.rollback()
                existing = _find(state_session, room)
                if existing is not None and _completed(existing):
                    if not _session_can_replay(state_session, room):
                        return await call_next(request)
                    if existing.request_hash != request_hash:
                        return _body_conflict(request, existing)
                    return _replay(existing)
                if (
                    existing is not None
                    and existing.request_hash is not None
                    and existing.request_hash != request_hash
                ):
                    return _conflict(request, _KEY_MISMATCH_CODE, MSG_KEY_MISMATCH)
                return _conflict(request, _IN_FLIGHT_CODE, MSG_IN_FLIGHT)

            # 释放读会话连接；lease_session 的事务继续持有 advisory lock 直到响应保存/清理完成。
            state_session.close()
            try:
                response = await call_next(request)
            except Exception:
                try:
                    _forget(room, request_hash, placeholder_id)
                except Exception:  # pragma: no cover
                    logger.warning("清理幂等占位失败 path=%s", request.url.path, exc_info=True)
                raise

            body, buffered = await _buffered(response)
            if response.status_code < 400:
                try:
                    _save(
                        room, response.status_code, _json_body(body), request_hash, placeholder_id
                    )
                except Exception:  # pragma: no cover - 记录失败不能影响已成功的业务响应
                    logger.warning("保存幂等响应失败 path=%s", request.url.path, exc_info=True)
            else:
                try:
                    _forget(room, request_hash, placeholder_id)
                except Exception:  # pragma: no cover
                    logger.warning("清理幂等占位失败 path=%s", request.url.path, exc_info=True)
            return buffered
        finally:
            try:
                lease_session.rollback()
            except Exception:  # pragma: no cover
                logger.warning("释放幂等租约失败 path=%s", request.url.path, exc_info=True)
            finally:
                lease_session.close()
                state_session.close()


def _save(
    room: tuple[str, str, str, str],
    status_code: int,
    body: dict | None,
    request_hash: str,
    record_id: int,
) -> None:
    if body is None:
        _forget(room, request_hash, record_id)
        return
    with SessionLocal() as session:
        # 仅更新本请求创建的占位（主键 + 指纹 + 仍未完成），不能把旧响应写到新请求记录上。
        token_hash, method, path, key = room
        session.execute(
            update(IdempotencyRecord)
            .where(
                IdempotencyRecord.id == record_id,
                IdempotencyRecord.token_hash == token_hash,
                IdempotencyRecord.method == method,
                IdempotencyRecord.path == path,
                IdempotencyRecord.idem_key == key,
                IdempotencyRecord.request_hash == request_hash,
                IdempotencyRecord.status_code.is_(None),
            )
            .values(status_code=status_code, response_body=body)
        )
        session.commit()


def _forget(
    room: tuple[str, str, str, str],
    request_hash: str,
    record_id: int,
) -> None:
    with SessionLocal() as session:
        token_hash, method, path, key = room
        session.execute(
            delete(IdempotencyRecord).where(
                IdempotencyRecord.id == record_id,
                IdempotencyRecord.token_hash == token_hash,
                IdempotencyRecord.method == method,
                IdempotencyRecord.path == path,
                IdempotencyRecord.idem_key == key,
                IdempotencyRecord.request_hash == request_hash,
                IdempotencyRecord.status_code.is_(None),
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
