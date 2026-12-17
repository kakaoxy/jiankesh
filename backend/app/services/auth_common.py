"""登录/会话公共辅助：当前用户类型、角色上下文、会话窗口与登录尝试记录。"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.permissions import ALL_SYSTEM_PERMISSION_KEYS, ordered_scopes
from app.core.security import mask_phone
from app.models.department import Department
from app.models.login_attempt import AuthLoginAttempt
from app.models.role import Role, RolePermission, UserRole
from app.models.user import User
from app.schemas.auth import DepartmentRef, LoginResponse, LoginUser, RoleRef

MSG_INVALID_CREDENTIALS = "账号或密码错误"
MSG_DETAIL_INVALID = "账号或密码错误"
SESSION_LAST_SEEN_THROTTLE = timedelta(minutes=5)


@dataclass(slots=True)
class CurrentUser:
    id: int
    name: str
    account: str
    phone: str
    department_id: int
    department_name: str
    roles: list[RoleRef]
    effective_scopes: list[str]
    permissions: set[str]
    must_change_password: bool
    last_login_at: datetime | None
    session_id: uuid.UUID

    @property
    def role_codes(self) -> list[str]:
        return [role.code for role in self.roles]


@dataclass(slots=True)
class LoginResult:
    response: LoginResponse
    token: str
    max_age: int | None
    expires_at: datetime


def _client_ip(request: Request) -> str:
    return request.client.host if request.client and request.client.host else "unknown"


def _role_context(db: Session, user_id: int) -> tuple[list[RoleRef], list[str], set[str]]:
    rows = db.execute(
        select(Role.id, Role.code, Role.name, Role.data_scope)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(UserRole.user_id == user_id)
        .order_by(Role.id)
    ).all()
    roles = [
        RoleRef(id=row.id, code=row.code, name=row.name, data_scope=row.data_scope) for row in rows
    ]
    is_admin = any(row.code == "admin" for row in rows)
    scopes: set[str] = {row.data_scope for row in rows if row.data_scope}
    permissions: set[str] = set()
    role_ids = [row.id for row in rows]
    if role_ids:
        permissions = set(
            db.scalars(
                select(RolePermission.permission_key).where(RolePermission.role_id.in_(role_ids))
            ).all()
        )
    if is_admin:
        # 文档 §7.3：管理员权限取并集后再叠加全部 system.*，不依赖 role_permissions 存量。
        permissions.update(ALL_SYSTEM_PERMISSION_KEYS)
    return roles, ordered_scopes(scopes), permissions


def _department_name(db: Session, department_id: int) -> str:
    name = db.scalar(select(Department.name).where(Department.id == department_id))
    return name or ""


def _build_login_user(db: Session, user: User) -> LoginUser:
    roles, scopes, permissions = _role_context(db, user.id)
    return LoginUser(
        id=user.id,
        name=user.name,
        account=user.account,
        phone_masked=mask_phone(user.phone),
        department=DepartmentRef(
            id=user.department_id, name=_department_name(db, user.department_id)
        ),
        roles=roles,
        effective_scopes=scopes,
        permissions=sorted(permissions),
    )


def _session_window(remember: bool) -> tuple[datetime, int | None]:
    now = datetime.now(UTC)
    if remember:
        return (
            now + timedelta(days=settings.session_remember_days),
            settings.session_remember_days * 86400,
        )
    return now + timedelta(hours=settings.session_hours), None


def _count_recent_failures(
    db: Session,
    *,
    user_id: int | None,
    login_key: str,
    window_start: datetime,
) -> int:
    condition = (
        AuthLoginAttempt.user_id == user_id
        if user_id is not None
        else AuthLoginAttempt.login_key_hash == login_key
    )
    return (
        db.scalar(
            select(func.count())
            .select_from(AuthLoginAttempt)
            .where(
                condition,
                AuthLoginAttempt.success.is_(False),
                AuthLoginAttempt.attempted_at >= window_start,
            )
        )
        or 0
    )


def _record_attempt(
    db: Session,
    *,
    user_id: int | None,
    login_key: str,
    ip: str,
    success: bool,
    attempted_at: datetime,
) -> None:
    db.add(
        AuthLoginAttempt(
            user_id=user_id,
            login_key_hash=login_key,
            ip=ip,
            success=success,
            attempted_at=attempted_at,
        )
    )
