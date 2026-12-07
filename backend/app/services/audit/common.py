"""操作日志公共依赖：时间窗、筛选、脱敏、字段标签、CSV 单元格。"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, Select, and_, or_, select
from sqlalchemy.orm import Session

from app.core.audit_actions import AUDIT_ACTIONS, AUDIT_MODULES
from app.core.config import settings
from app.core.errors import AppError
from app.models.audit_log import AuditLog
from app.models.role import Role, UserRole
from app.models.user import User

SHANGHAI = ZoneInfo("Asia/Shanghai")

MSG_RANGE_TOO_LONG = "时间范围不能超过 180 天"
MSG_RANGE_REVERSED = "开始日期不能晚于结束日期"
MSG_MODULE_INVALID = "模块不合法"
MSG_ACTION_INVALID = "动作不合法"
MSG_RANGE_UNSUPPORTED = "不支持的时间范围"
MSG_LOG_NOT_FOUND = "日志不存在或已过保留期"
MSG_TASK_NOT_FOUND = "导出任务不存在"
MSG_EXPORT_TOO_LARGE = "导出数据量过大，请缩小时间范围"
MSG_EXPORT_TOO_MANY = "导出任务过多，请稍后再试"
MSG_EXPORT_EXPIRED = "导出文件已过期，请重新导出"

SYSTEM_OPERATOR_KEYWORD = "系统"

# 详情 diff 字段中文名（§3.7）：单一映射来源，未知键回退原始 key。
AUDIT_FIELD_LABELS: dict[str, str] = {
    "name": "姓名",
    "account": "登录账号",
    "phone": "手机号",
    "role_ids": "角色",
    "roles": "角色",
    "department_id": "归属部门",
    "department": "归属部门",
    "status": "状态",
    "remark": "备注",
    "password": "密码",
    "code": "角色标识",
    "description": "描述",
    "data_scope": "数据范围",
    "granted_keys": "功能权限",
    "added": "新增权限",
    "removed": "移除权限",
    "granted_count": "权限数量",
    "is_builtin": "内置角色",
    "q": "关键词",
    "role": "角色筛选",
    "role_code": "角色筛选",
    "rows": "行数",
    "from": "开始日期",
    "to": "结束日期",
    "module": "模块",
    "action": "动作",
    "object": "对象",
    "operator": "操作人",
    "reason": "原因",
    "email": "邮箱",
    "title": "标题",
}


@dataclass(slots=True)
class AuditFilter:
    """查询条件（日期为 Asia/Shanghai 自然日）。"""

    from_: date | None = None
    to: date | None = None
    operator: str | None = None
    module: str | None = None
    action: str | None = None
    object: str | None = None
    page: int = 1
    page_size: int = 9


def _validate_filters(filters: AuditFilter) -> None:
    if filters.module and filters.module not in AUDIT_MODULES:
        raise AppError(
            MSG_MODULE_INVALID,
            code=42201,
            status_code=422,
            field_errors={"module": MSG_MODULE_INVALID},
        )
    if filters.action and filters.action not in AUDIT_ACTIONS:
        raise AppError(
            MSG_ACTION_INVALID,
            code=42201,
            status_code=422,
            field_errors={"action": MSG_ACTION_INVALID},
        )


def resolve_window(
    filters: AuditFilter, *, now: datetime | None = None
) -> tuple[datetime, datetime]:
    """返回 [下界, 上界]；默认近 7 天（今天与 6 天前），跨度上限 180 天。"""
    _validate_filters(filters)
    current = (now or datetime.now(UTC)).astimezone(SHANGHAI)
    end_date = filters.to or current.date()
    start_date = filters.from_ or (end_date - timedelta(days=6))
    if start_date > end_date:
        raise AppError(
            MSG_RANGE_REVERSED,
            code=42201,
            status_code=422,
            field_errors={"from": MSG_RANGE_REVERSED},
        )
    if (end_date - start_date).days + 1 > settings.audit_retention_days:
        raise AppError(
            MSG_RANGE_TOO_LONG, code=42201, status_code=422, field_errors={"to": MSG_RANGE_TOO_LONG}
        )

    lower = datetime.combine(start_date, time.min, tzinfo=SHANGHAI)
    upper = datetime.combine(end_date, time.max, tzinfo=SHANGHAI)
    retention_lower = current - timedelta(days=settings.audit_retention_days)
    return max(lower, retention_lower), upper


def filter_conditions(filters: AuditFilter) -> list[ColumnElement[bool]]:
    """把筛选条件转成 WHERE 子句（不含时间窗，时间窗由调用方叠加）。"""
    _validate_filters(filters)
    conditions: list[ColumnElement[bool]] = []
    keyword = (filters.operator or "").strip()
    if keyword:
        if keyword == SYSTEM_OPERATOR_KEYWORD:
            conditions.append(AuditLog.actor_id.is_(None))
        else:
            pattern = f"%{keyword}%"
            conditions.append(
                or_(
                    AuditLog.actor_name.ilike(pattern),
                    AuditLog.actor_id.in_(select(User.id).where(User.account.ilike(pattern))),
                )
            )
    if filters.module:
        conditions.append(AuditLog.module == filters.module)
    if filters.action:
        conditions.append(AuditLog.action_code == filters.action)
    object_keyword = (filters.object or "").strip()
    if object_keyword:
        pattern = f"%{object_keyword}%"
        conditions.append(
            or_(AuditLog.object_name.ilike(pattern), AuditLog.object_id.ilike(pattern))
        )
    return conditions


def filtered_query(filters: AuditFilter, *, now: datetime | None = None) -> Select[Any]:
    """列表/导出共用的基础查询：时间窗 + 筛选 + 固定排序。"""
    lower, upper = resolve_window(filters, now=now)
    conditions = [
        AuditLog.occurred_at >= lower,
        AuditLog.occurred_at <= upper,
        *filter_conditions(filters),
    ]
    return (
        select(AuditLog)
        .where(and_(*conditions))
        .order_by(AuditLog.occurred_at.desc(), AuditLog.id.desc())
    )


def is_admin(current: Any) -> bool:
    """IP 仅 admin 角色可见（§5.3）。"""
    return "admin" in current.role_codes


def user_is_admin(db: Session, user_id: int) -> bool:
    return (
        db.scalar(
            select(Role.code)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user_id, Role.code == "admin")
            .limit(1)
        )
        is not None
    )


def field_labels_for(before: dict[str, Any] | None, after: dict[str, Any] | None) -> dict[str, str]:
    keys: list[str] = []
    for snapshot in (before, after):
        for key in snapshot or {}:
            if key not in keys:
                keys.append(key)
    return {key: AUDIT_FIELD_LABELS.get(key, key) for key in keys}


def range_summary(filters: AuditFilter, now: datetime | None = None) -> str:
    """导出审计的筛选摘要（近 7 天 / 起止日期）。"""
    if filters.from_ is None and filters.to is None:
        return "近 7 天"
    lower, upper = resolve_window(filters, now=now)
    return f"{lower.astimezone(SHANGHAI):%Y-%m-%d} 至 {upper.astimezone(SHANGHAI):%Y-%m-%d}"
