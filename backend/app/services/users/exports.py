"""用户导出 CSV 与部门 / 可分配角色选项。"""

import csv
import io
from datetime import datetime

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.permissions import DATA_SCOPE_LABELS
from app.core.security import mask_phone
from app.models.department import Department
from app.models.role import Role
from app.models.user import User
from app.schemas.user import AssignableRole, DepartmentItem, UserFilter
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.users.common import (
    SHANGHAI,
    STATUS_LABELS,
    _actor,
    _apply_filters,
    _apply_scope_filter,
    _department_map,
    _roles_map,
    _scopes_of,
)


def _format_last_login(value: datetime | None) -> str:
    if value is None:
        return "未登录"
    local = value.astimezone(SHANGHAI)
    now = datetime.now(SHANGHAI)
    if local.date() == now.date():
        return f"今日 {local:%H:%M}"
    if (now.date() - local.date()).days == 1:
        return f"昨日 {local:%H:%M}"
    if local.year == now.year:
        return f"{local:%m-%d %H:%M}"
    return f"{local:%Y-%m-%d}"


def _csv_cell(value: str) -> str:
    text = value.replace("\r", " ").replace("\n", " ")
    if text.startswith(("=", "+", "-", "@")):
        return "'" + text
    return text


def export_users(
    db: Session,
    request: Request,
    current: CurrentUser,
    filters: UserFilter,
) -> tuple[str, int, str]:
    """返回 (csv 文本, 行数, 文件名)；超过上限抛 422/42201。"""
    base = _apply_filters(select(User), filters)
    base = _apply_scope_filter(base, current.effective_scopes, current.department_id)
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    if total > settings.user_export_max_rows:
        raise AppError("导出数据量过大，请缩小筛选范围", code=42201, status_code=422)

    users = list(db.scalars(base.order_by(User.created_at.desc(), User.id.desc())).all())
    roles = _roles_map(db, [user.id for user in users])
    departments = _department_map(db, {user.department_id for user in users})

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "姓名",
            "登录账号",
            "手机号",
            "角色",
            "数据范围",
            "归属部门",
            "状态",
            "最近登录",
            "创建时间",
        ]
    )
    for user in users:
        user_roles = roles.get(user.id, [])
        scopes = " + ".join(DATA_SCOPE_LABELS.get(scope, scope) for scope in _scopes_of(user_roles))
        writer.writerow(
            [
                _csv_cell(user.name),
                _csv_cell(user.account),
                _csv_cell(mask_phone(user.phone)),
                _csv_cell("、".join(role.name for role in user_roles)),
                _csv_cell(scopes),
                _csv_cell(departments.get(user.department_id, "")),
                _csv_cell(STATUS_LABELS.get(user.status, user.status)),
                _csv_cell(_format_last_login(user.last_login_at)),
                _csv_cell(user.created_at.astimezone(SHANGHAI).strftime("%Y-%m-%d %H:%M")),
            ]
        )

    filename = f"users_{datetime.now(SHANGHAI):%Y%m%d_%H%M}.csv"
    record_audit(
        db,
        request,
        action_code="user.export",
        result="success",
        actor=_actor(db, current),
        object_type="user",
        detail_summary=f"导出用户名单 {len(users)} 行",
        after={
            "q": filters.q or "",
            "role": filters.role or "",
            "status": filters.status or "",
            "department": filters.department,
            "rows": len(users),
        },
    )
    db.commit()
    return buffer.getvalue(), len(users), filename


def list_departments(db: Session) -> list[DepartmentItem]:
    rows = db.execute(
        select(Department.id, Department.name)
        .where(Department.enabled.is_(True))
        .order_by(Department.sort_order, Department.id)
    ).all()
    return [DepartmentItem(id=row.id, name=row.name) for row in rows]


def list_assignable_roles(db: Session, current: CurrentUser) -> list[AssignableRole]:
    roles = list(db.scalars(select(Role).order_by(Role.id)).all())
    is_admin = "admin" in current.role_codes
    return [
        AssignableRole(
            id=role.id,
            code=role.code,
            name=role.name,
            description=role.description,
            data_scope=role.data_scope,
        )
        for role in roles
        if is_admin or role.code != "admin"
    ]
