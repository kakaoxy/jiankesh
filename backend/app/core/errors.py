import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class AppError(Exception):
    """业务异常：HTTP 状态码按语义选择，响应体统一为 code/message/request_id。"""

    def __init__(self, message: str, *, code: int = 1, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


def request_id_of(request: Request) -> str:
    return getattr(request.state, "request_id", "-")


def error_content(code: int, message: str, request: Request | None = None) -> dict[str, Any]:
    content: dict[str, Any] = {"code": code, "message": message}
    if request is not None:
        # 供访问日志输出业务码（结构化日志字段 `code`），不额外暴露给客户端。
        request.state.error_code = code
        content["request_id"] = request_id_of(request)
    return content


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_content(exc.code, exc.message, request),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        # 文档契约：只取第一条校验错误作为 message。
        first = exc.errors()[0] if exc.errors() else {}
        message = str(first.get("msg", "参数校验失败"))
        return JSONResponse(
            status_code=422,
            content=jsonable_encoder(error_content(42201, message, request)),
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_content(exc.status_code * 100, str(exc.detail), request),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        # 5xx 指标统一由 RequestContextMiddleware 按响应码统计，这里不重复计数。
        logger.exception("未处理异常 request_id=%s", request_id_of(request), exc_info=exc)
        return JSONResponse(
            status_code=500,
            content=error_content(50000, "服务器内部错误", request),
        )
