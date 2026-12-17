"""全局请求体上限（替代 Starlette 默认 `max_body_size` 的纯文本英文 413）。

Starlette 的 `RequestBodyLimitMiddleware` 位于全部用户中间件外层，超限时直接返回
`text/plain` 的 `Content Too Large`，绕过 RequestContext / SecurityHeaders
（缺 request_id 与安全响应头）。这里改用项目内纯 ASGI 中间件，放在
RequestContext → SecurityHeaders → CSRF → BodyLimit → Idempotency → CORS 的顺序中：

- Content-Length 预判：声明值 > 上限时立即 413，不读取 body、不创建幂等占位；
- 流式读取超限：累计 `http.request` 实际字节数，超限即 413 并中止下游；
- 响应为统一中文 JSON（含 request_id），外层中间件仍会补齐 X-Request-ID 与安全头；
- 上限在应用创建时按 `settings.order_attachment_max_bytes * 2` 快照（与原 Starlette
  `max_body_size` 一次性取值一致）；运行期 monkeypatch 单文件上限只影响附件处理器，
  不会把全局请求体上限一起缩小。
"""

import json

from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

TOO_LARGE_CODE = 41300
TOO_LARGE_MESSAGE = "请求体过大"


class _BodyTooLarge(Exception):
    """内部控制流：请求体超过上限，中止下游继续解析。"""


def _content_length(scope: Scope) -> int | None:
    raw = Headers(scope=scope).get("content-length")
    if raw is None:
        return None
    try:
        value = int(raw)
    except ValueError:
        return None
    return value if value >= 0 else None


async def _send_too_large(scope: Scope, send: Send) -> None:
    state = scope.setdefault("state", {})
    request_id = state.get("request_id") or "-"
    # 供 RequestContextMiddleware 的访问日志输出 code=41300（外层尚未记录时已写入）。
    state["error_code"] = TOO_LARGE_CODE
    payload = {"code": TOO_LARGE_CODE, "message": TOO_LARGE_MESSAGE, "request_id": request_id}
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    await send(
        {
            "type": "http.response.start",
            "status": 413,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode("ascii")),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body, "more_body": False})


class BodyLimitMiddleware:
    """限制请求体总字节数；超限返回 HTTP 413 + 中文 JSON 错误体。"""

    def __init__(self, app: ASGIApp, max_body_size: int) -> None:
        self.app = app
        self.max_body_size = max_body_size

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        max_bytes = self.max_body_size
        content_length = _content_length(scope)
        if content_length is not None and content_length > max_bytes:
            await _send_too_large(scope, send)
            return

        received = 0
        too_large_sent = False
        response_started = False

        async def limited_receive() -> Message:
            nonlocal received, too_large_sent
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > max_bytes:
                    if not too_large_sent and not response_started:
                        too_large_sent = True
                        await _send_too_large(scope, send)
                    raise _BodyTooLarge()
            return message

        async def limited_send(message: Message) -> None:
            nonlocal response_started
            if too_large_sent:
                # 413 已直接发送：下游（如 FastAPI 将读取异常转换的 400）响应一律丢弃。
                return
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, limited_send)
        except _BodyTooLarge:
            # 超限响应已在 limited_receive 中发送；若下游已先开始响应则无法改写，继续抛出。
            if response_started and not too_large_sent:  # pragma: no cover - 极端流式场景
                raise
        finally:
            if too_large_sent:
                scope.setdefault("state", {})["error_code"] = TOO_LARGE_CODE
