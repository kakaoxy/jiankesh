"""用户模块公共依赖：响应组装、筛选、唯一性校验、角色/部门解析、会话撤销与最后管理员守卫。"""

import secrets
import string
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from fastapi import Request
from sqlalchemy import Select, or_, select, text, update
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.permissions import ordered_scopes
from app.core.security import (
    SlidingWindowRateLimiter,
    mask_phone,
)
from app.models.department import Department
from app.models.role import Role, UserRole
from app.models.session import AuthSession
from app.models.user import User
from app.schemas.auth import DepartmentRef, RoleRef
from app.schemas.user import (
    UserFilter,
    UserResponse,
)
from app.services.auth import CurrentUser

SHANGHAI = ZoneInfo("Asia/Shanghai")
STATUS_LABELS = {"active": "启用", "disabled": "已停用", "pending": "待激活"}
VALID_STATUSES = set(STATUS_LABELS)
MSG_USER_NOT_FOUND = "用户不存在"
MSG_LAST_ADMIN = "必须保留至少一名启用的管理员"
MSG_SELF_ROLE_OR_DEPT = "不能修改自己的角色或部门"

reset_password_limiter = SlidingWindowRateLimiter()
_DB_ID_MAX = 2_147_483_647


def _valid_db_id(value: int) -> bool:
    return 1 <= value <= _DB_ID_MAX


def _client_ip(request: Request) -> str:
    return request.client.host if request.client and request.client.host else "unknown"


def _user_or_404(db: Session, user_id: int) -> User:
    if not _valid_db_id(user_id):
        raise AppError(MSG_USER_NOT_FOUND, code=40401, status_code=404)
    user = db.get(User, user_id)
    if user is None:
        raise AppError(MSG_USER_NOT_FOUND, code=40401, status_code=404)
    return user


def _department_map(db: Session, department_ids: set[int]) -> dict[int, str]:
    if not department_ids:
        return {}
    rows = db.execute(
        select(Department.id, Department.name).where(Department.id.in_(department_ids))
    ).all()
    return {row.id: row.name for row in rows}


def _roles_map(db: Session, user_ids: list[int]) -> dict[int, list[RoleRef]]:
    if not user_ids:
        return {}
    rows = db.execute(
        select(UserRole.user_id, Role.id, Role.code, Role.name, Role.data_scope)
        .join(Role, Role.id == UserRole.role_id)
        .where(UserRole.user_id.in_(user_ids))
        .order_by(UserRole.user_id, Role.id)
    ).all()
    result: dict[int, list[RoleRef]] = {}
    for row in rows:
        result.setdefault(row.user_id, []).append(
            RoleRef(id=row.id, code=row.code, name=row.name, data_scope=row.data_scope)
        )
    return result


def _scopes_of(roles: list[RoleRef]) -> list[str]:
    return ordered_scopes({role.data_scope for role in roles if role.data_scope})


def _to_response(
    user: User,
    *,
    roles: list[RoleRef],
    department_name: str,
    include_remark: bool,
) -> UserResponse:
    return UserResponse(
        id=user.id,
        name=user.name,
        account=user.account,
        phone_masked=mask_phone(user.phone),
        department=DepartmentRef(id=user.department_id, name=department_name),
        roles=roles,
        effective_scopes=_scopes_of(roles),
        status=user.status,
        last_login_at=user.last_login_at,
        remark=user.remark if include_remark else None,
        created_at=user.created_at,
        updated_at=user.updated_at,
    )


def _build_responses(db: Session, users: list[User], *, include_remark: bool) -> list[UserResponse]:
    user_ids = [user.id for user in users]
    roles = _roles_map(db, user_ids)
    departments = _department_map(db, {user.department_id for user in users})
    return [
        _to_response(
            user,
            roles=roles.get(user.id, []),
            department_name=departments.get(user.department_id, ""),
            include_remark=include_remark,
        )
        for user in users
    ]


def _single_response(db: Session, user: User, *, include_remark: bool = True) -> UserResponse:
    return _build_responses(db, [user], include_remark=include_remark)[0]


def _assert_phone_available(db: Session, phone: str, *, exclude_id: int | None = None) -> None:
    condition = [User.phone == phone]
    if exclude_id is not None:
        condition.append(User.id != exclude_id)
    if db.scalar(select(User.id).where(*condition)) is not None:
        raise AppError(
            "该手机号已被使用",
            code=40902,
            status_code=409,
            field_errors={"phone": "该手机号已被使用"},
        )


def _assert_account_available(db: Session, account: str) -> None:
    if db.scalar(select(User.id).where(User.account == account)) is not None:
        raise AppError(
            "该登录账号已存在",
            code=40901,
            status_code=409,
            field_errors={"account": "该登录账号已存在"},
        )


def _resolve_roles(db: Session, current: CurrentUser, role_ids: list[int]) -> list[Role]:
    unique_ids = list(dict.fromkeys(role_ids))
    if not unique_ids:
        raise AppError(
            "请至少选择一个角色",
            code=42201,
            status_code=422,
            field_errors={"role_ids": "请至少选择一个角色"},
        )
    if any(not _valid_db_id(role_id) for role_id in unique_ids):
        raise AppError(
            "角色不存在", code=42201, status_code=422, field_errors={"role_ids": "角色不存在"}
        )
    roles = list(db.scalars(select(Role).where(Role.id.in_(unique_ids))).all())
    if len(roles) != len(unique_ids):
        raise AppError(
            "角色不存在", code=42201, status_code=422, field_errors={"role_ids": "角色不存在"}
        )
    if any(role.code == "admin" for role in roles) and "admin" not in current.role_codes:
        raise AppError(
            "无权分配管理员角色",
            code=42201,
            status_code=422,
            field_errors={"role_ids": "无权分配管理员角色"},
        )
    return sorted(roles, key=lambda role: role.id)


def _resolve_department(db: Session, department_id: int) -> Department:
    if not _valid_db_id(department_id):
        raise AppError(
            "请选择有效的归属部门",
            code=42201,
            status_code=422,
            field_errors={"department_id": "请选择有效的归属部门"},
        )
    department = db.get(Department, department_id)
    if department is None or not department.enabled:
        raise AppError(
            "请选择有效的归属部门",
            code=42201,
            status_code=422,
            field_errors={"department_id": "请选择有效的归属部门"},
        )
    return department


def _revoke_sessions(db: Session, user_id: int) -> None:
    db.execute(
        update(AuthSession)
        .where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )


def _active_admin_ids(db: Session) -> list[int]:
    """对启用管理员加锁计数，供最后管理员守卫使用（§5.4）。"""
    return list(
        db.scalars(
            select(User.id)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(Role.code == "admin", User.status == "active")
            .with_for_update(of=User)
        ).all()
    )


def _assert_last_admin_survives(db: Session, *, removed_user_id: int) -> None:
    remaining = [user_id for user_id in _active_admin_ids(db) if user_id != removed_user_id]
    if not remaining:
        raise AppError(MSG_LAST_ADMIN, code=40905, status_code=409)


def _generate_temporary_password() -> str:
    alphabet = string.ascii_letters + string.digits + "!@#$%^&*"
    while True:
        candidate = "".join(secrets.choice(alphabet) for _ in range(16))
        classes = sum(
            (
                any(char.isupper() for char in candidate),
                any(char.islower() for char in candidate),
                any(char.isdigit() for char in candidate),
                any(not char.isalnum() for char in candidate),
            )
        )
        if classes == 4:
            return candidate


def department_subtree_ids(db: Session, department_id: int) -> set[int]:
    """部门数据范围 = 本部门及递归子部门（00-总览与阶段规划 §4.4）。"""
    rows = db.execute(
        text(
            """
            WITH RECURSIVE subtree AS (
                SELECT id FROM departments WHERE id = :root
                UNION ALL
                SELECT child.id
                FROM departments AS child
                JOIN subtree AS parent ON child.parent_id = parent.id
            )
            SELECT id FROM subtree
            """
        ),
        {"root": department_id},
    ).all()
    return {row[0] for row in rows}


def assert_user_in_scope(db: Session, current: CurrentUser, user: User) -> None:
    """写操作的数据范围校验：与列表/详情共用同一套 all/department/self 口径。"""
    if user.id == current.id:
        return
    target_codes = {role.code for role in _roles_map(db, [user.id]).get(user.id, [])}
    if "admin" in target_codes and "admin" not in current.role_codes:
        raise AppError("无权操作管理员账号", code=40301, status_code=403)
    if "all" in current.effective_scopes:
        return
    if (
        "department" in current.effective_scopes
        and user.department_id is not None
        and user.department_id in department_subtree_ids(db, current.department_id)
    ):
        return
    raise AppError("无权操作该用户", code=40301, status_code=403)


def assert_department_in_scope(db: Session, current: CurrentUser, department_id: int) -> None:
    """新建用户时也只能落在自己的数据范围内。"""
    if "all" in current.effective_scopes:
        return
    if "department" in current.effective_scopes and department_id in department_subtree_ids(
        db, current.department_id
    ):
        return
    raise AppError("无权在该部门下创建用户", code=40301, status_code=403)


def _apply_scope_filter(
    db: Session, query: Select, current_scopes: list[str], current_department: int
):
    """数据范围：全量不过滤；部门范围看本部门及子部门；其余只看自己（阶段 3 仅管理员可访问）。"""
    if "all" in current_scopes:
        return query
    if "department" in current_scopes:
        return query.where(User.department_id.in_(department_subtree_ids(db, current_department)))
    return query.where(User.id == -1)


def _apply_filters(query: Select, filters: UserFilter) -> Select:
    keyword = (filters.q or "").strip()
    if keyword:
        like = f"%{keyword}%"
        query = query.where(
            or_(
                User.name.ilike(like),
                User.account.ilike(like),
                User.phone.ilike(like),
            )
        )
    if filters.role:
        role_key = filters.role.strip()
        role_condition = (
            Role.code == role_key if not role_key.isdigit() else Role.id == int(role_key)
        )
        member_ids = (
            select(UserRole.user_id).join(Role, Role.id == UserRole.role_id).where(role_condition)
        )
        query = query.where(User.id.in_(member_ids))
    if filters.status:
        if filters.status not in VALID_STATUSES:
            raise AppError(
                "状态筛选值不合法",
                code=42201,
                status_code=422,
                field_errors={"status": "状态筛选值不合法"},
            )
        query = query.where(User.status == filters.status)
    if filters.department is not None:
        query = query.where(User.department_id == filters.department)
    return query


def _actor(db: Session, current: CurrentUser) -> User | None:
    return db.get(User, current.id)
