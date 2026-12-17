import logging
import re
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")

# Starlette 解析 multipart 失败时抛 HTTPException(400, 英文 detail)；对外统一中文文案。
_MULTIPART_DETAIL_MESSAGES: dict[str, str] = {
    "Invalid multipart data.": "请求体格式不正确，请检查上传内容",
    "Missing boundary in multipart.": "请求体格式不正确，请检查上传内容",
    'The Content-Disposition header field "name" must be provided.': "请求体格式不正确",
}

# 路由未命中/方法不允许时 Starlette 默认 detail 为英文；对外统一中文契约。
_HTTP_STATUS_MESSAGES: dict[int, str] = {
    404: "接口不存在",
    405: "请求方法不被支持",
}


def _http_detail_text(detail: object) -> str:
    text = str(detail)
    if text in _MULTIPART_DETAIL_MESSAGES:
        return _MULTIPART_DETAIL_MESSAGES[text]
    if text.startswith(("Field exceeded maximum size", "Part exceeded maximum size")):
        return "上传内容超过大小限制"
    if text.startswith(("Too many fields", "Too many files")):
        return "上传字段或文件数量过多"
    return text


class AppError(Exception):
    """业务异常：HTTP 状态码按语义选择，响应体统一为 code/message/request_id。

    field_errors 用于业务校验错误的前端字段定位；键必须是 Pydantic/表单字段名，
    不传表示该错误无法归因到单一字段（权限、未找到、冲突等）。
    """

    def __init__(
        self,
        message: str,
        *,
        code: int = 1,
        status_code: int = 400,
        field_errors: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.field_errors = field_errors


def request_id_of(request: Request) -> str:
    return getattr(request.state, "request_id", "-")


def error_content(
    code: int,
    message: str,
    request: Request | None = None,
    *,
    field_errors: dict[str, str] | None = None,
) -> dict[str, Any]:
    content: dict[str, Any] = {"code": code, "message": message}
    if field_errors:
        content["fieldErrors"] = field_errors
        content["detail"] = [
            {"loc": ["body", field], "msg": text, "type": "value_error"}
            for field, text in field_errors.items()
        ]
    if request is not None:
        # 供访问日志输出业务码（结构化日志字段 `code`），不额外暴露给客户端。
        request.state.error_code = code
        content["request_id"] = request_id_of(request)
    return content


def _field_key(loc: object) -> str | None:
    if not isinstance(loc, (list, tuple)) or len(loc) <= 1:
        return None
    key = loc[-1]
    if not isinstance(key, str) or key in ("", "__root__"):
        return None
    return key


def _zh_validation_message(error: dict[str, Any]) -> str:
    """把 Pydantic 校验错误转成统一中文，避免英文原文直接进 toast。"""
    kind = str(error.get("type", ""))
    ctx = error.get("ctx") if isinstance(error.get("ctx"), dict) else {}
    if kind == "missing":
        return "该字段为必填项"
    if kind in {"string_too_short", "too_short"}:
        return f"长度不能少于 {ctx.get('min_length', '?')} 个字符"
    if kind in {"string_too_long", "too_long"}:
        return f"长度不能超过 {ctx.get('max_length', '?')} 个字符"
    if kind == "greater_than":
        return f"必须大于 {ctx.get('gt', '?')}"
    if kind == "greater_than_equal":
        return f"不能小于 {ctx.get('ge', '?')}"
    if kind == "less_than":
        return f"必须小于 {ctx.get('lt', '?')}"
    if kind == "less_than_equal":
        return f"不能大于 {ctx.get('le', '?')}"
    if kind == "decimal_max_places":
        return f"小数位数不能超过 {ctx.get('decimal_places', '?')} 位"
    if kind == "decimal_max_digits":
        return f"数字总位数不能超过 {ctx.get('max_digits', '?')} 位"
    if kind in {"string_type", "int_type", "decimal_type", "bool_type", "list_type", "dict_type"}:
        return "类型不正确"
    if kind in {
        "int_parsing",
        "decimal_parsing",
        "float_parsing",
        "bool_parsing",
        "url_parsing",
        "json_invalid",
    }:
        return "格式不正确"
    if kind in {"date_parsing", "date_from_datetime_parsing", "datetime_parsing", "time_parsing"}:
        return "日期或时间格式不正确"
    if kind in {"enum", "literal_error"}:
        return "取值不合法"
    if kind == "extra_forbidden":
        # extra="forbid" 的请求体字段（如已下线的 follow_up_id/receiver_id）需明确告知客户端。
        return "不支持该字段"
    if kind == "string_pattern_mismatch":
        return "格式不正确"
    if kind == "value_error":
        text = str(error.get("msg", "")).removeprefix("Value error, ").strip()
        # 业务 validator 的中文文案原样保留；英文内部异常统一兜底，避免泄露。
        return text if _CJK_RE.search(text) else "参数校验失败"
    # 自定义 PydanticCustomError（如 phone_invalid）的 msg 已是业务中文文案，原样透出。
    text = str(error.get("msg", "")).strip()
    return text if _CJK_RE.search(text) else "参数校验失败"


def _validation_detail(
    errors: list[dict[str, Any]],
) -> tuple[str, list[dict[str, Any]], dict[str, str]]:
    detail: list[dict[str, Any]] = []
    field_errors: dict[str, str] = {}
    for error in errors:
        message = _zh_validation_message(error)
        loc = error.get("loc") or []
        detail.append({"loc": list(loc), "msg": message, "type": "value_error"})
        key = _field_key(loc)
        if key:
            field_errors.setdefault(key, message)
    message = detail[0]["msg"] if detail else "参数校验失败"
    return message, detail, field_errors


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_content(exc.code, exc.message, request, field_errors=exc.field_errors),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        message, detail, field_errors = _validation_detail(exc.errors())
        content = error_content(42201, message, request, field_errors=field_errors or None)
        content["detail"] = detail
        return JSONResponse(status_code=422, content=jsonable_encoder(content))

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = _HTTP_STATUS_MESSAGES.get(exc.status_code) or _http_detail_text(exc.detail)
        # 405 的 Allow 等语义响应头必须保留（RFC 9110），不能因统一 JSON 错误体丢失。
        return JSONResponse(
            status_code=exc.status_code,
            content=error_content(exc.status_code * 100, message, request),
            headers=exc.headers,
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        # 5xx 指标统一由 RequestContextMiddleware 按响应码统计，这里不重复计数。
        logger.exception("未处理异常 request_id=%s", request_id_of(request), exc_info=exc)
        return JSONResponse(
            status_code=500,
            content=error_content(50000, "服务器内部错误", request),
        )
