"""角色模块公共依赖：详情组装、成员计数、权限键校验与审计差异。"""

from collections.abc import Iterable

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.business_permissions import (
    ALL_BUSINESS_KEYS,
    APPLICABLE_KEYS,
    is_applicable,
)
from app.core.errors import AppError
from app.core.permissions import DATA_SCOPE_LABELS
from app.models.role import Role, RolePermission, UserRole
from app.models.user import User
from app.schemas.role import RolePermissionState, RoleSummary
from app.services.audit import record_audit
from app.services.auth import CurrentUser

ADMIN_CODE = "admin"

MSG_ROLE_NOT_FOUND = "角色不存在"
MSG_BUILTIN_DELETE = "内置角色不可删除"
MSG_ROLE_IN_USE = "角色仍被成员使用，不能删除"
MSG_ADMIN_FIXED = "管理员角色的权限与数据范围不可修改"
MSG_MEMBER_NOT_FOUND = "该用户不属于此角色"
MSG_PERMISSION_INVALID = "权限键不合法"
_DB_ID_MAX = 2_147_483_647


def _valid_db_id(value: int) -> bool:
    return 1 <= value <= _DB_ID_MAX


def _role_or_404(db: Session, role_id: int) -> Role:
    if not _valid_db_id(role_id):
        raise AppError(MSG_ROLE_NOT_FOUND, code=40401, status_code=404)
    role = db.get(Role, role_id)
    if role is None:
        raise AppError(MSG_ROLE_NOT_FOUND, code=40401, status_code=404)
    return role


def _member_counts(db: Session, role_ids: Iterable[int]) -> dict[int, int]:
    ids = list(role_ids)
    if not ids:
        return {}
    rows = db.execute(
        select(UserRole.role_id, func.count())
        .where(UserRole.role_id.in_(ids))
        .group_by(UserRole.role_id)
    ).all()
    return {role_id: count for role_id, count in rows}


def _member_total(db: Session) -> int:
    """全系统拥有任一角色的去重用户数（§5.1，不是 member_count 求和）。"""
    return db.scalar(select(func.count(func.distinct(UserRole.user_id)))) or 0


def _updated_by_names(db: Session, user_ids: Iterable[int | None]) -> dict[int, str]:
    ids = {user_id for user_id in user_ids if user_id is not None}
    if not ids:
        return {}
    rows = db.execute(select(User.id, User.name).where(User.id.in_(ids))).all()
    return {row.id: row.name for row in rows}


def _to_summary(role: Role, *, member_count: int, updated_by_name: str | None) -> RoleSummary:
    return RoleSummary(
        id=role.id,
        code=role.code,
        name=role.name,
        description=role.description,
        is_builtin=role.is_builtin,
        data_scope=role.data_scope,
        member_count=member_count,
        updated_at=role.updated_at,
        updated_by=role.updated_by,
        updated_by_name=updated_by_name,
    )


def _summaries(db: Session, roles: list[Role]) -> list[RoleSummary]:
    counts = _member_counts(db, [role.id for role in roles])
    names = _updated_by_names(db, [role.updated_by for role in roles])
    return [
        _to_summary(
            role,
            member_count=counts.get(role.id, 0),
            updated_by_name=names.get(role.updated_by) if role.updated_by else None,
        )
        for role in roles
    ]


def _stored_keys(db: Session, role_id: int) -> set[str]:
    return set(
        db.scalars(
            select(RolePermission.permission_key).where(RolePermission.role_id == role_id)
        ).all()
    )


def _granted_keys(db: Session, role: Role) -> set[str]:
    """管理员角色固定为全部可授予项（§4.2），其余取库里已授予的可授予键。"""
    if role.code == ADMIN_CODE:
        return set(APPLICABLE_KEYS)
    return _stored_keys(db, role.id).intersection(APPLICABLE_KEYS)


def _permission_states(db: Session, role: Role) -> list[RolePermissionState]:
    granted = _granted_keys(db, role)
    return [
        RolePermissionState(key=key, granted=key in granted, applicable=is_applicable(key))
        for key in ALL_BUSINESS_KEYS
    ]


def _validate_granted_keys(raw_keys: list[str]) -> set[str]:
    """校验并规范化 granted_keys：去重、未知/不适用拒绝、缺 view 自动补齐（§4.3）。"""
    if len(set(raw_keys)) != len(raw_keys):
        raise AppError(
            "权限键重复", code=42201, status_code=422, field_errors={"granted_keys": "权限键重复"}
        )
    unknown = [key for key in raw_keys if key not in APPLICABLE_KEYS]
    if unknown:
        raise AppError(
            f"{MSG_PERMISSION_INVALID}：{unknown[0]}",
            code=42201,
            status_code=422,
            field_errors={"granted_keys": f"{MSG_PERMISSION_INVALID}：{unknown[0]}"},
        )
    keys = set(raw_keys)
    for key in list(keys):
        resource, _, action = key.rpartition(".")
        if action != "view":
            # 勾选任一操作权限必须同时具备查看（与前端联动规则一致）；
            # 但仅当该资源的查看权限可授予时才联动补齐（销售人分配只开放编辑）。
            view_key = f"{resource}.view"
            if view_key in APPLICABLE_KEYS:
                keys.add(view_key)
    return keys


def _scope_label(scope: str) -> str:
    return DATA_SCOPE_LABELS.get(scope, scope)


def _diff_granted(before: set[str], after: set[str]) -> dict[str, object]:
    return {
        "added": sorted(after - before),
        "removed": sorted(before - after),
    }


def _actor(db: Session, current: CurrentUser) -> User | None:
    return db.get(User, current.id)


def _audit(
    db: Session,
    request: Request,
    current: CurrentUser,
    *,
    action_code: str,
    object_type: str,
    object_id: str,
    object_name: str,
    detail_summary: str,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    record_audit(
        db,
        request,
        action_code=action_code,
        result="success",
        actor=_actor(db, current),
        object_type=object_type,
        object_id=object_id,
        object_name=object_name,
        detail_summary=detail_summary,
        before=before,
        after=after,
    )
