"""操作日志导出：任务创建、后台执行、轮询、下载与过期清理（§3.8 / §5.4）。"""

from __future__ import annotations

import csv
import io
import logging
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING

from fastapi import Request
from fastapi.responses import FileResponse
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core import metrics
from app.core.config import settings
from app.core.csv import csv_cell
from app.core.db import SessionLocal
from app.core.errors import AppError
from app.models.audit_export_task import AuditExportTask
from app.models.audit_log import AuditLog
from app.models.user import User
from app.schemas.audit import AuditExportRequest, ExportTask
from app.services.audit.common import (
    MSG_EXPORT_EXPIRED,
    MSG_EXPORT_TOO_LARGE,
    MSG_EXPORT_TOO_MANY,
    MSG_TASK_NOT_FOUND,
    SHANGHAI,
    AuditFilter,
    filtered_query,
    range_summary,
    user_is_admin,
)
from app.services.audit.writer import write_audit

if TYPE_CHECKING:
    from app.services.auth import CurrentUser

logger = logging.getLogger(__name__)

CSV_HEADER = ["日志ID", "操作时间", "操作人", "模块", "动作", "对象", "IP", "结果", "详情摘要"]
RESULT_LABELS = {"success": "成功", "failure": "失败"}
MASKED_IP = "***"


def _to_filter(payload: AuditExportRequest) -> AuditFilter:
    return AuditFilter(
        from_=payload.from_,
        to=payload.to,
        operator=payload.operator,
        module=payload.module,
        action=payload.action,
        object=payload.object,
    )


def _as_date(value: object) -> date | None:
    if not isinstance(value, str) or not value:
        return None
    return datetime.strptime(value, "%Y-%m-%d").date()


def _as_text(value: object) -> str | None:
    if not isinstance(value, str) or not value:
        return None
    return value


def _filter_from_json(filters_json: dict[str, object]) -> AuditFilter:
    """从任务快照还原筛选条件（ISO 日期 → date）。"""
    return AuditFilter(
        from_=_as_date(filters_json.get("from")),
        to=_as_date(filters_json.get("to")),
        operator=_as_text(filters_json.get("operator")),
        module=_as_text(filters_json.get("module")),
        action=_as_text(filters_json.get("action")),
        object=_as_text(filters_json.get("object")),
    )


def _actor_of(db: Session, current: CurrentUser) -> User | None:
    return db.get(User, current.id)


def _export_dir() -> Path:
    directory = Path(settings.audit_export_dir)
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _safe_export_path(file_path: str) -> Path | None:
    """只允许下载/清理导出目录内的文件，防止 DB 中路径被污染后读取任意文件。"""
    directory = _export_dir().resolve()
    path = Path(file_path).resolve()
    if not path.is_relative_to(directory):
        return None
    return path


def _row_count(db: Session, filters: AuditFilter) -> int:
    base = filtered_query(filters)
    return db.scalar(select(func.count()).select_from(base.subquery())) or 0


def create_export_task(
    db: Session, request: Request, current: CurrentUser, payload: AuditExportRequest
) -> ExportTask:
    """校验上限与并发数后落任务，返回 pending 状态（由路由排后台任务）。"""
    filters = _to_filter(payload)
    rows = _row_count(db, filters)
    if rows > settings.audit_export_max_rows:
        raise AppError(MSG_EXPORT_TOO_LARGE, code=42202, status_code=422)

    # 并发上限必须串行判定：先锁当前用户的 users 行，再计数，避免两个并发请求都读到
    # running=2 后一起落库突破 concurrent_limit（审计导出接口本身有 429 语义）。
    db.execute(select(User.id).where(User.id == current.id).with_for_update()).scalar_one()
    running = (
        db.scalar(
            select(func.count())
            .select_from(AuditExportTask)
            .where(
                AuditExportTask.user_id == current.id,
                AuditExportTask.status.in_(("pending", "processing")),
            )
        )
        or 0
    )
    if running >= settings.audit_export_concurrent_limit:
        raise AppError(MSG_EXPORT_TOO_MANY, code=42901, status_code=429)

    now = datetime.now(UTC)
    summary = range_summary(filters)
    task = AuditExportTask(
        user_id=current.id,
        filters_json={
            "from": filters.from_.isoformat() if filters.from_ else None,
            "to": filters.to.isoformat() if filters.to else None,
            "operator": filters.operator or None,
            "module": filters.module or None,
            "action": filters.action or None,
            "object": filters.object or None,
        },
        status="pending",
        expires_at=now + timedelta(days=settings.audit_export_task_retention_days),
    )
    db.add(task)
    write_audit(
        db,
        actor=_actor_of(db, current),
        module=None,
        action_code="audit.export",
        result="success",
        request=request,
        object_type="audit_log",
        object_name=f"操作日志（{summary}）",
        detail_summary=f"导出操作日志 {rows} 行（{summary}）",
        after_json={
            "rows": rows,
            "from": filters.from_.isoformat() if filters.from_ else None,
            "to": filters.to.isoformat() if filters.to else None,
        },
    )
    db.commit()
    return ExportTask(task_id=task.id, status="pending", download_url=None, error=None)


def _write_csv(db: Session, task: AuditExportTask) -> tuple[Path, int, int]:
    filters = _filter_from_json(task.filters_json)
    logs = list(db.scalars(filtered_query(filters).limit(settings.audit_export_max_rows)).all())
    show_ip = user_is_admin(db, task.user_id)
    actor_ids = {log.actor_id for log in logs if log.actor_id is not None}
    accounts: dict[int, str | None] = {}
    if actor_ids:
        accounts = {
            row.id: row.account
            for row in db.execute(select(User.id, User.account).where(User.id.in_(actor_ids)))
        }

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(CSV_HEADER)
    for log in logs:
        actor = ""
        if log.actor_id is not None:
            account = accounts.get(log.actor_id)
            actor = (
                f"{log.actor_name or '已删除用户'}（{account}）"
                if account
                else (log.actor_name or "已删除用户")
            )
        writer.writerow(
            [
                csv_cell(str(log.id)),
                csv_cell(log.occurred_at.astimezone(SHANGHAI).strftime("%Y-%m-%d %H:%M:%S")),
                csv_cell(actor),
                csv_cell(log.module),
                csv_cell(log.action),
                csv_cell(log.object_name or log.object_id or ""),
                csv_cell(log.ip if show_ip else MASKED_IP),
                csv_cell(RESULT_LABELS.get(log.result, log.result)),
                csv_cell(log.detail_summary or ""),
            ]
        )

    directory = _export_dir()
    name = f"audit_logs_{datetime.now(SHANGHAI):%Y%m%d_%H%M}_{uuid.uuid4().hex[:8]}.csv"
    path = directory / name
    payload = buffer.getvalue().encode("utf-8-sig")
    path.write_bytes(payload)
    return path, len(payload), len(logs)


def run_export_task(task_id: uuid.UUID) -> None:
    """后台执行导出（自建 Session，不依赖请求生命周期）；状态只允许前进。"""
    with SessionLocal() as db:
        task = db.get(AuditExportTask, task_id)
        if task is None or task.status in ("completed", "failed"):
            return
        task.status = "processing"
        db.commit()
        try:
            path, size, rows = _write_csv(db, task)
            now = datetime.now(UTC)
            task.status = "completed"
            task.file_path = str(path)
            task.file_size = size
            task.row_count = rows
            task.completed_at = now
            task.expires_at = now + timedelta(days=settings.audit_export_task_retention_days)
            db.commit()
        except Exception:
            # 只记录堆栈到应用日志；对外只给安全文案（§5.4）。
            metrics.incr(metrics.EXPORT_FAILED)
            logger.exception("导出任务失败: %s", task_id)
            db.rollback()
            task = db.get(AuditExportTask, task_id)
            if task is not None and task.status not in ("completed", "failed"):
                task.status = "failed"
                task.error = "导出失败，请重试"[:255]
                db.commit()


def _owned_task(db: Session, current: CurrentUser, task_id: uuid.UUID) -> AuditExportTask:
    task = db.get(AuditExportTask, task_id)
    if task is None or task.user_id != current.id:
        raise AppError(MSG_TASK_NOT_FOUND, code=40401, status_code=404)
    return task


def _download_deadline(task: AuditExportTask) -> datetime:
    """下载有效期从完成时刻起算（§3.8：链接 10 分钟有效）。"""
    return (task.completed_at or task.created_at) + timedelta(
        minutes=settings.audit_export_download_minutes
    )


def get_export_task(db: Session, current: CurrentUser, task_id: uuid.UUID) -> ExportTask:
    task = _owned_task(db, current, task_id)
    now = datetime.now(UTC)
    url = None
    # 与下载接口同一判定：过期的任务不再给链接，前端据此提示重新导出（§3.8）。
    if task.status == "completed" and task.expires_at >= now and _download_deadline(task) >= now:
        url = f"/api/v1/audit-logs/export/{task.id}/download"
    return ExportTask(task_id=task.id, status=task.status, download_url=url, error=task.error)


def download_export(db: Session, current: CurrentUser, task_id: uuid.UUID) -> FileResponse:
    """下载链接按完成时间 + `audit_export_download_minutes` 计时（§3.8）。"""
    task = _owned_task(db, current, task_id)
    now = datetime.now(UTC)
    if task.expires_at < now or _download_deadline(task) < now:
        raise AppError(MSG_EXPORT_EXPIRED, code=41001, status_code=410)
    if task.status != "completed" or not task.file_path:
        raise AppError(MSG_TASK_NOT_FOUND, code=40401, status_code=404)
    path = _safe_export_path(task.file_path)
    if path is None or not path.is_file():
        raise AppError(MSG_TASK_NOT_FOUND, code=40401, status_code=404)
    return FileResponse(
        path,
        media_type="text/csv; charset=utf-8",
        filename=path.name,
    )


def cleanup_audit_exports() -> tuple[int, int]:
    """删除过期任务记录与文件，并清理目录内 7 天前的孤儿文件；只写应用日志。"""
    now = datetime.now(UTC)
    deleted_tasks = 0
    deleted_files = 0
    with SessionLocal() as db:
        expired = list(
            db.scalars(select(AuditExportTask).where(AuditExportTask.expires_at < now)).all()
        )
        for task in expired:
            if task.file_path:
                path = _safe_export_path(task.file_path)
                if path is not None and path.is_file():
                    path.unlink(missing_ok=True)
                    deleted_files += 1
        if expired:
            db.execute(delete(AuditExportTask).where(AuditExportTask.expires_at < now))
            db.commit()
            deleted_tasks = len(expired)

    directory = Path(settings.audit_export_dir)
    if directory.is_dir():
        threshold = now - timedelta(days=settings.audit_export_task_retention_days)
        for path in directory.glob("audit_logs_*.csv"):
            try:
                modified = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC)
            except OSError:  # pragma: no cover - 文件刚被删除
                continue
            if modified < threshold:
                path.unlink(missing_ok=True)
                deleted_files += 1
    return deleted_tasks, deleted_files


def purge_expired_audit_logs() -> int:
    """保留期清理：删除 `occurred_at < now - audit_retention_days`，不写审计。"""
    threshold = datetime.now(UTC) - timedelta(days=settings.audit_retention_days)
    with SessionLocal() as db:
        result = db.execute(delete(AuditLog).where(AuditLog.occurred_at < threshold))
        db.commit()
        return result.rowcount or 0
