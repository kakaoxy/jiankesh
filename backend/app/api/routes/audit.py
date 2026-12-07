"""操作日志路由（阶段 5 §5.2）：列表 / 详情 / 统计 / 字典 / 导出。"""

import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_permission
from app.core.db import get_db
from app.schemas.audit import (
    AuditExportRequest,
    AuditLogDetail,
    AuditLogList,
    AuditOptions,
    AuditStats,
    ExportTask,
)
from app.services import audit as audit_service

router = APIRouter(tags=["audit"])

DbDep = Annotated[Session, Depends(get_db)]


@router.get(
    "/audit-logs/stats",
    response_model=AuditStats,
    summary="操作日志统计",
    dependencies=[Depends(require_permission("system.audit.view"))],
)
def read_audit_stats(
    db: DbDep,
    range_: Annotated[str, Query(alias="range")] = "today",
) -> AuditStats:
    return audit_service.audit_stats(db, range_)


@router.get(
    "/audit-logs/options",
    response_model=AuditOptions,
    summary="操作日志筛选字典",
    dependencies=[Depends(require_permission("system.audit.view"))],
)
def read_audit_options() -> AuditOptions:
    return audit_service.audit_options()


# 导出相关路由必须定义在 `/audit-logs/{log_id}` 之前，否则 `export` 会被当作 id。
@router.post(
    "/audit-logs/export",
    response_model=ExportTask,
    status_code=status.HTTP_202_ACCEPTED,
    summary="导出操作日志",
    dependencies=[
        Depends(require_permission("system.audit.view")),
        Depends(require_permission("system.audit.export")),
    ],
)
def create_audit_export(
    payload: AuditExportRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current: CurrentUserDep,
    db: DbDep,
) -> ExportTask:
    task = audit_service.create_export_task(db, request, current, payload)
    background_tasks.add_task(audit_service.run_export_task, task.task_id)
    return task


@router.get(
    "/audit-logs/export/{task_id}",
    response_model=ExportTask,
    summary="查询导出任务",
    dependencies=[Depends(require_permission("system.audit.export"))],
)
def read_audit_export(task_id: uuid.UUID, current: CurrentUserDep, db: DbDep) -> ExportTask:
    return audit_service.get_export_task(db, current, task_id)


@router.get(
    "/audit-logs/export/{task_id}/download",
    response_class=FileResponse,
    summary="下载导出文件",
    dependencies=[Depends(require_permission("system.audit.export"))],
)
def download_audit_export(task_id: uuid.UUID, current: CurrentUserDep, db: DbDep) -> FileResponse:
    return audit_service.download_export(db, current, task_id)


@router.get(
    "/audit-logs",
    response_model=AuditLogList,
    summary="操作日志列表",
    dependencies=[Depends(require_permission("system.audit.view"))],
)
def read_audit_logs(
    current: CurrentUserDep,
    db: DbDep,
    from_: Annotated[date | None, Query(alias="from")] = None,
    to: Annotated[date | None, Query()] = None,
    operator: Annotated[str | None, Query(max_length=64)] = None,
    module: Annotated[str | None, Query(max_length=32)] = None,
    action: Annotated[str | None, Query(max_length=64)] = None,
    object: Annotated[str | None, Query(max_length=64)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    # 超过上限按 100 处理，不报错（§5.2）。
    page_size: Annotated[int, Query(ge=1)] = 9,
) -> AuditLogList:
    filters = audit_service.AuditFilter(
        from_=from_,
        to=to,
        operator=operator,
        module=module,
        action=action,
        object=object,
        page=page,
        page_size=page_size,
    )
    return audit_service.list_audit_logs(db, current, filters)


@router.get(
    "/audit-logs/{log_id}",
    response_model=AuditLogDetail,
    summary="操作日志详情",
    dependencies=[Depends(require_permission("system.audit.view"))],
)
def read_audit_log(log_id: int, current: CurrentUserDep, db: DbDep) -> AuditLogDetail:
    return audit_service.get_audit_log(db, current, log_id)
