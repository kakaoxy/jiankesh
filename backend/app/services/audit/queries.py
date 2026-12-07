"""操作日志查询：统计、列表、详情。"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit_actions import AUDIT_ACTION_OPTIONS, AUDIT_MODULES
from app.core.config import settings
from app.core.errors import AppError
from app.models.audit_log import AuditLog
from app.models.user import User
from app.schemas.audit import (
    AuditActionOption,
    AuditActor,
    AuditLogDetail,
    AuditLogItem,
    AuditLogList,
    AuditOptions,
    AuditStats,
)
from app.services.audit.common import (
    MSG_LOG_NOT_FOUND,
    MSG_RANGE_UNSUPPORTED,
    SHANGHAI,
    AuditFilter,
    field_labels_for,
    filtered_query,
    is_admin,
)
from app.services.audit.writer import sanitize_snapshot

if TYPE_CHECKING:
    from app.services.auth import CurrentUser


def _actor_map(db: Session, actor_ids: set[int]) -> dict[int, str | None]:
    if not actor_ids:
        return {}
    rows = db.execute(select(User.id, User.account).where(User.id.in_(actor_ids))).all()
    return {row.id: row.account for row in rows}


def _to_item(log: AuditLog, accounts: dict[int, str | None], *, show_ip: bool) -> AuditLogItem:
    actor = None
    if log.actor_id is not None:
        actor = AuditActor(
            id=log.actor_id,
            name=log.actor_name or "已删除用户",
            account=accounts.get(log.actor_id),
        )
    return AuditLogItem(
        id=log.id,
        occurred_at=log.occurred_at,
        actor=actor,
        module=log.module,
        action=log.action,
        action_code=log.action_code,
        sensitive=log.sensitive,
        object_type=log.object_type,
        object_id=log.object_id,
        object_name=log.object_name,
        ip=log.ip if show_ip else None,
        result="failure" if log.result == "failure" else "success",
        detail_summary=log.detail_summary,
        request_id=log.request_id,
    )


def list_audit_logs(db: Session, current: CurrentUser, filters: AuditFilter) -> AuditLogList:
    page = max(filters.page, 1)
    page_size = min(max(filters.page_size, 1), 100)
    base = filtered_query(filters)
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    logs = list(db.scalars(base.offset((page - 1) * page_size).limit(page_size)).all())
    accounts = _actor_map(db, {log.actor_id for log in logs if log.actor_id is not None})
    show_ip = is_admin(current)
    return AuditLogList(
        items=[_to_item(log, accounts, show_ip=show_ip) for log in logs],
        total=total,
        page=page,
        page_size=page_size,
    )


def get_audit_log(db: Session, current: CurrentUser, log_id: int) -> AuditLogDetail:
    log = db.get(AuditLog, log_id)
    now = datetime.now(UTC)
    threshold = now - timedelta(days=settings.audit_retention_days)
    if log is None or log.occurred_at < threshold:
        raise AppError(MSG_LOG_NOT_FOUND, code=40401, status_code=404)
    accounts = _actor_map(db, {log.actor_id} if log.actor_id is not None else set())
    item = _to_item(log, accounts, show_ip=is_admin(current))
    before = sanitize_snapshot(log.before_json)
    after = sanitize_snapshot(log.after_json)
    return AuditLogDetail(
        **item.model_dump(),
        before_json=before,
        after_json=after,
        user_agent=log.user_agent,
        failure_reason=log.failure_reason,
        field_labels=field_labels_for(before, after),
    )


def _count(db: Session, *conditions: Any) -> int:
    return db.scalar(select(func.count()).select_from(AuditLog).where(*conditions)) or 0


def audit_stats(db: Session, range_key: str) -> AuditStats:
    """统计不应用列表筛选（§4.5）；range 只接受 today。"""
    if range_key != "today":
        raise AppError(
            MSG_RANGE_UNSUPPORTED,
            code=42201,
            status_code=422,
            field_errors={"range": MSG_RANGE_UNSUPPORTED},
        )
    now = datetime.now(UTC)
    local_now = now.astimezone(SHANGHAI)
    today_start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    today_start_utc = today_start.astimezone(UTC)
    yesterday_start_utc = (today_start - timedelta(days=1)).astimezone(UTC)
    yesterday_same_utc = now - timedelta(days=1)
    seven_day_start_utc = (today_start - timedelta(days=6)).astimezone(UTC)

    today_operations = _count(
        db, AuditLog.occurred_at >= today_start_utc, AuditLog.occurred_at <= now
    )
    yesterday_operations = _count(
        db,
        AuditLog.occurred_at >= yesterday_start_utc,
        AuditLog.occurred_at <= yesterday_same_utc,
    )
    delta: int | None = None
    if yesterday_operations:
        delta = round((today_operations - yesterday_operations) / yesterday_operations * 100)
    return AuditStats(
        today_operations=today_operations,
        today_delta_percent=delta,
        sensitive_today=_count(
            db,
            AuditLog.occurred_at >= today_start_utc,
            AuditLog.occurred_at <= now,
            AuditLog.sensitive.is_(True),
        ),
        sensitive_7d=_count(
            db,
            AuditLog.occurred_at >= seven_day_start_utc,
            AuditLog.occurred_at <= now,
            AuditLog.sensitive.is_(True),
        ),
        failed_today=_count(
            db,
            AuditLog.occurred_at >= today_start_utc,
            AuditLog.occurred_at <= now,
            AuditLog.result == "failure",
        ),
    )


def audit_options() -> AuditOptions:
    """筛选字典：模块与动作全部来自后端常量，前端不硬编码（§4.2）。"""
    return AuditOptions(
        modules=list(AUDIT_MODULES),
        actions=[AuditActionOption(**option) for option in AUDIT_ACTION_OPTIONS],
    )
