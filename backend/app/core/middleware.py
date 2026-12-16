import logging
import time
import uuid
from urllib.parse import urlsplit

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core import metrics
from app.core.config import settings

logger = logging.getLogger(__name__)

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


class RequestContextMiddleware(BaseHTTPMiddleware):
    """为每个请求分配/透传 request_id，写入响应头，并输出一行结构化访问日志。"""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        incoming = request.headers.get("x-request-id", "").strip()
        request.state.request_id = incoming[:64] if incoming else f"req_{uuid.uuid4().hex}"
        request.state.error_code = 0
        started = time.perf_counter()
        response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.request_id
        elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
        status = response.status_code
        if status >= 500:
            metrics.incr(metrics.HTTP_5XX)
        logger.info(
            "请求完成",
            extra={
                "request_id": request.state.request_id,
                "method": request.method,
                "route": request.url.path,
                "status": status,
                "duration_ms": elapsed_ms,
                "code": request.state.error_code,
            },
        )
        return response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        if request.url.path.startswith(f"{settings.api_v1_prefix}/auth"):
            response.headers["Cache-Control"] = "no-store"
        return response


def _origin_tuple(value: str) -> tuple[str, str, int] | None:
    try:
        parts = urlsplit(value.strip())
        hostname = parts.hostname
        port = parts.port
    except ValueError:
        return None
    if not parts.scheme or not hostname:
        return None
    # 畸形 host:port（如 localhost:3000.evil.example）会在 parts.port 抛 ValueError；
    # 必须与 urlsplit 一并按非法来源处理，返回 403 而不是未处理异常 500。
    resolved_port = port or (443 if parts.scheme == "https" else 80)
    return parts.scheme.lower(), hostname.lower(), resolved_port


def _allowed_origins() -> set[tuple[str, str, int]]:
    raw = [*settings.app_origin.split(","), *settings.cors_origins]
    return {parsed for item in raw if (parsed := _origin_tuple(item)) is not None}


def _same_origin(value: str) -> bool:
    candidate = _origin_tuple(value)
    return candidate is not None and candidate in _allowed_origins()


class CSRFOriginMiddleware(BaseHTTPMiddleware):
    """携带会话 Cookie 的写请求必须来自 APP_ORIGIN 同源；无 Cookie 的纯 Bearer 请求跳过。

    只要请求带了会话 Cookie，服务端认证就可能取 Cookie（extract_session_token 优先 Cookie），
    因此即使同时附带任意 Authorization: Bearer 头也不能跳过来源校验。
    """

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if request.method in UNSAFE_METHODS and request.cookies.get(settings.session_cookie_name):
            origin = request.headers.get("origin") or request.headers.get("referer")
            if not origin or not _same_origin(origin):
                logger.warning(
                    "拒绝跨站写请求 path=%s origin=%s request_id=%s",
                    request.url.path,
                    origin,
                    getattr(request.state, "request_id", "-"),
                )
                return JSONResponse(
                    status_code=403,
                    content={
                        "code": 40301,
                        "message": "请求来源校验失败",
                        "request_id": getattr(request.state, "request_id", "-"),
                    },
                )
        return await call_next(request)
