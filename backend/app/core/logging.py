"""结构化日志（06-验收与发布.md §5.2 S6-S07）。

应用日志统一输出 JSON 单行：`ts`/`level`/`logger`/`message`，请求日志额外带
`request_id`/`method`/`route`/`status`/`duration_ms`/`code`。`request_id` 与响应头
`X-Request-ID` 同源，便于按请求串联。

用户输入只作为独立字段或结构化参数写入，禁止拼进 message 后再序列化
（`extra` 里的非标量会被转成字符串，换行会被 JSON 转义，不会污染日志行）。
"""

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

_RESERVED = frozenset(logging.LogRecord("", 0, "", 0, "", (), None).__dict__) | {
    "message",
    "asctime",
    "taskName",
}


class JsonFormatter(logging.Formatter):
    """把 LogRecord 序列化为单行 JSON。"""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for key, value in record.__dict__.items():
            if key in _RESERVED or key.startswith("_"):
                continue
            scalar = isinstance(value, str | int | float | bool | None)
            payload[key] = value if scalar else str(value)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_logging(level: int = logging.INFO) -> None:
    """幂等配置根 logger：清空既有 handler 后挂一个 JSON handler 到 stdout。"""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(level)
    # uvicorn 默认自带 handler，会绕过根 logger 的格式；清掉后由根 logger 统一输出。
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        uvicorn_logger = logging.getLogger(name)
        uvicorn_logger.handlers.clear()
        uvicorn_logger.propagate = True
    # 访问日志由 RequestContextMiddleware 输出（含 request_id/duration/code），
    # uvicorn.access 再打一遍会产生重复行且缺 request_id。
    logging.getLogger("uvicorn.access").disabled = True
    # httpx 在 INFO 级别打印完整请求 URL；微信 GET 接口把 AppSecret/access_token 放在
    # query string（/sns/jscode2session、/cgi-bin/*），默认配置会把凭据写进应用日志。
    # 出站请求的结果由业务日志按 errcode/业务码记录，这里关闭其 URL 级 INFO 日志。
    for name in ("httpx", "httpcore"):
        logging.getLogger(name).setLevel(logging.WARNING)
