import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import settings
from app.core.db import SessionLocal
from app.core.errors import register_exception_handlers
from app.core.middleware import (
    CSRFOriginMiddleware,
    RequestContextMiddleware,
    SecurityHeadersMiddleware,
)
from app.services.auth import cleanup_expired_sessions

logger = logging.getLogger(__name__)


CLEANUP_INTERVAL_SECONDS = 24 * 60 * 60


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


async def _cleanup_loop() -> None:
    while True:
        await asyncio.sleep(CLEANUP_INTERVAL_SECONDS)
        await asyncio.to_thread(_run_cleanup, "每日定时")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    await asyncio.to_thread(_run_cleanup, "启动")
    cleanup_task = asyncio.create_task(_cleanup_loop())
    try:
        yield
    finally:
        cleanup_task.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup_task


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="间客权证（房屋交易按揭订单管理系统）三端共用 API。",
        lifespan=lifespan,
    )
    # add_middleware 后添加者位于外层：请求顺序 RequestContext → SecurityHeaders → CSRF → CORS。
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(CSRFOriginMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestContextMiddleware)
    register_exception_handlers(app)
    app.include_router(api_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
