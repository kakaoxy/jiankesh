import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from datetime import date, datetime

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router, metrics_router
from app.core.body_limit import BodyLimitMiddleware
from app.core.config import settings
from app.core.db import SessionLocal
from app.core.errors import register_exception_handlers
from app.core.idempotency import IdempotencyMiddleware, purge_expired_idempotency
from app.core.logging import configure_logging
from app.core.middleware import (
    CSRFOriginMiddleware,
    RequestContextMiddleware,
    SecurityHeadersMiddleware,
)
from app.services.audit import cleanup_audit_exports, purge_expired_audit_logs
from app.services.audit.common import SHANGHAI
from app.services.auth import cleanup_expired_sessions
from app.services.wechat import drain_pending

logger = logging.getLogger(__name__)


# 每日维护（会话清理 + 保留期清理）在 03:00 后首次检查时执行；60 秒轮询 + 日期防重，
# 不引入 APScheduler。
MAINTENANCE_CHECK_INTERVAL_SECONDS = 60
MAINTENANCE_HOUR = 3
_last_maintenance_date: date | None = None


def _run_cleanup(reason: str) -> None:
    """清理过期会话与登录尝试；失败只写应用日志，不阻断启动与请求。"""
    try:
        with SessionLocal() as db:
            sessions_deleted, attempts_deleted = cleanup_expired_sessions(db)
        logger.info(
            "%s清理完成：过期会话 %s 条，登录尝试记录 %s 条",
            reason,
            sessions_deleted,
            attempts_deleted,
        )
    except Exception:
        # 迁移尚未执行时允许应用启动，健康检查不依赖数据库；错误必须留痕。
        logger.warning("%s清理失败（数据库可能尚未迁移）", reason, exc_info=True)


def _run_export_cleanup(reason: str) -> None:
    """清理过期导出任务与文件；失败只写应用日志。"""
    try:
        tasks_deleted, files_deleted = cleanup_audit_exports()
        logger.info("%s导出清理完成：任务 %s 条，文件 %s 个", reason, tasks_deleted, files_deleted)
    except Exception:
        logger.warning("%s导出清理失败", reason, exc_info=True)


def _maintenance_due(now: datetime) -> bool:
    """今日 03:00 后首次调用返回 True，其余返回 False（模块级日期防重）。"""
    global _last_maintenance_date
    today = now.date()
    if now.hour < MAINTENANCE_HOUR or _last_maintenance_date == today:
        return False
    _last_maintenance_date = today
    return True


def _run_purge(reason: str) -> None:
    try:
        deleted = purge_expired_audit_logs()
        idempotency_deleted = purge_expired_idempotency()
        logger.info(
            "%s保留期清理完成：删除审计日志 %s 条、幂等记录 %s 条",
            reason,
            deleted,
            idempotency_deleted,
        )
    except Exception:
        logger.warning("%s保留期清理失败", reason, exc_info=True)


async def _cleanup_loop() -> None:
    while True:
        await asyncio.sleep(MAINTENANCE_CHECK_INTERVAL_SECONDS)
        if not _maintenance_due(datetime.now(SHANGHAI)):
            continue
        await asyncio.to_thread(_run_cleanup, "每日 03:00")
        await asyncio.to_thread(_run_export_cleanup, "每日 03:00")
        await asyncio.to_thread(_run_purge, "每日 03:00")


def _drain_wechat_notifications() -> None:
    """发送待发的服务号模板消息；失败只写日志，绝不影响请求与启动。"""
    try:
        handled = drain_pending()
        if handled:
            logger.info("服务号模板消息处理 %s 条", handled)
    except Exception:
        logger.warning("服务号模板消息下发异常", exc_info=True)


async def _wechat_notify_loop() -> None:
    """042：报单提醒的独立发送循环；开关关闭时不启动。"""
    while True:
        await asyncio.to_thread(_drain_wechat_notifications)
        await asyncio.sleep(settings.wechat_oa_send_interval_seconds)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    await asyncio.to_thread(_run_cleanup, "启动")
    await asyncio.to_thread(_run_export_cleanup, "启动")
    cleanup_task = asyncio.create_task(_cleanup_loop())
    notify_task = asyncio.create_task(_wechat_notify_loop()) if settings.wechat_oa_enabled else None
    try:
        yield
    finally:
        cleanup_task.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup_task
        if notify_task is not None:
            notify_task.cancel()
            with suppress(asyncio.CancelledError):
                await notify_task


def create_app(*, max_body_size: int | None = None) -> FastAPI:
    configure_logging()
    # 全局请求体上限在应用创建时一次性取值（与原 Starlette max_body_size 行为一致）；
    # 不能每次请求动态读 settings.order_attachment_max_bytes，否则附件处理器测试里
    # monkeypatch 单文件上限（如 8B）会把全局上限一并缩小而提前 413。
    body_limit = (
        max_body_size if max_body_size is not None else settings.order_attachment_max_bytes * 2
    )
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="间客权证（房屋交易按揭订单管理系统）三端共用 API。",
        # 请求体上限由 BodyLimitMiddleware 统一返回中文 JSON 413（不使用 Starlette
        # max_body_size：其默认 413 为英文纯文本且位于用户中间件外层，缺 request_id/安全头）。
        lifespan=lifespan,
    )
    # add_middleware 后添加者位于外层：请求顺序
    # RequestContext → SecurityHeaders → CORS → CSRF → BodyLimit → Idempotency。
    # CSRF 必须在幂等中间件之前：命中幂等回放也不能绕过来源校验。
    # BodyLimit 在 CSRF 之后、幂等之前：超限请求不创建幂等占位，且响应仍经过外层
    # RequestContext/SecurityHeaders 获得 request_id 与安全响应头。
    # CORS 必须在 CSRF/BodyLimit/Idempotency 外层，直出的 403/413/409/回放响应才带 CORS 头；
    # 仍在 RequestContext/SecurityHeaders 内层，预检也会获得 request_id 与安全响应头。
    app.add_middleware(IdempotencyMiddleware)
    app.add_middleware(BodyLimitMiddleware, max_body_size=body_limit)
    app.add_middleware(CSRFOriginMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestContextMiddleware)
    register_exception_handlers(app)
    app.include_router(api_router, prefix=settings.api_v1_prefix)
    # 监控指标在根路径，不参与 /api/v1 契约（06-验收与发布.md §8.3 ⑩）。
    app.include_router(metrics_router)
    return app


app = create_app()
