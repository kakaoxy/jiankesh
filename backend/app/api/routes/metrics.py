"""进程指标导出（06-验收与发布.md §8.3 ⑩）。

`GET /metrics` 输出 Prometheus 文本格式，供采集端抓取与告警。接口挂在根路径而不是
`/api/v1` 下：它不属于三端业务契约，不进 OpenAPI 业务分组。鉴权用独立 Token
（`METRICS_TOKEN`），不占用用户会话：采集端无法携带浏览器 Cookie，用会话鉴权会让
监控在会话过期后静默失效。Token 未配置时接口返回 404，避免默认暴露内部计数。
"""

import hmac

from fastapi import APIRouter, Header
from fastapi.responses import JSONResponse, PlainTextResponse

from app.core import metrics
from app.core.config import settings

router = APIRouter()


@router.get("/metrics", include_in_schema=False, response_model=None)
def read_metrics(
    authorization: str | None = Header(default=None),
) -> PlainTextResponse | JSONResponse:
    expected = settings.metrics_token
    if not expected:
        # 与全局 404 契约一致：对外中文错误，不因指标端点而保留英文 "Not Found"。
        return JSONResponse(status_code=404, content={"code": 40400, "message": "接口不存在"})
    supplied = ""
    if authorization and authorization.lower().startswith("bearer "):
        supplied = authorization[7:].strip()
    if not hmac.compare_digest(supplied, expected):
        return JSONResponse(
            status_code=401,
            content={"code": 40100, "message": "指标接口鉴权失败"},
            headers={"WWW-Authenticate": "Bearer"},
        )
    return PlainTextResponse(
        metrics.render_prometheus(),
        media_type="text/plain; version=0.0.4; charset=utf-8",
    )
