"""角色写操作：新建、编辑、权限保存、删除、移除成员。"""

from fastapi import Request
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.business_permissions import APPLICABLE_KEYS, permission_label
from app.core.errors import AppError
from app.core.permissions import DATA_SCOPE_LABELS
from app.models.role import Role, RolePermission, UserRole
from app.models.user import User
from app.schemas.role import (
    PermissionUpdate,
    RemoveMemberResponse,
    RoleCreate,
    RoleDetail,
    RoleUpdate,
)
from app.services.auth import CurrentUser
from app.services.roles.common import (
    ADMIN_CODE,
    MSG_ADMIN_FIXED,
    MSG_BUILTIN_DELETE,
    MSG_MEMBER_NOT_FOUND,
    MSG_ROLE_IN_USE,
    _audit,
    _granted_keys,
    _member_counts,
    _permission_states,
    _role_or_404,
    _scope_label,
    _stored_keys,
    _to_summary,
    _updated_by_names,
    _validate_granted_keys,
)
from app.services.users.common import _assert_last_admin_survives, _revoke_sessions


def _assert_code_available(db: Session, code: str) -> None:
    if db.scalar(select(Role.id).where(Role.code == code)) is not None:
        raise AppError("角色标识已存在", code=40906, status_code=409)


def _detail(db: Session, role: Role) -> RoleDetail:
    counts = _member_counts(db, [role.id])
    names = _updated_by_names(db, [role.updated_by])
    summary = _to_summary(
        role,
        member_count=counts.get(role.id, 0),
        updated_by_name=names.get(role.updated_by) if role.updated_by else None,
    )
    return RoleDetail(
        **summary.model_dump(),
        permissions=_permission_states(db, role),
        granted_count=len(_granted_keys(db, role)),
    )


def create_role(
    db: Session, request: Request, current: CurrentUser, payload: RoleCreate
) -> RoleDetail:
    code = payload.code.strip()
    _assert_code_available(db, code)

    source: Role | None = None
    if payload.copy_from_role_id is not None:
        if not 1 <= payload.copy_from_role_id <= 2_147_483_647:
            raise AppError(
                "复制来源角色不存在",
                code=42201,
                status_code=422,
                field_errors={"copy_from_role_id": "复制来源角色不存在"},
            )
        source = db.get(Role, payload.copy_from_role_id)
        if source is None:
            raise AppError(
                "复制来源角色不存在",
                code=42201,
                status_code=422,
                field_errors={"copy_from_role_id": "复制来源角色不存在"},
            )

    # 复制时继承来源角色的数据范围；未复制时用请求值（默认 self）（§3.9）。
    role = Role(
        code=code,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        is_builtin=False,
        data_scope=(
            source.data_scope
            if source is not None
            else (payload.data_scope.value if payload.data_scope is not None else "self")
        ),
        updated_by=current.id,
    )
    db.add(role)
    db.flush()

    copied = _granted_keys(db, source) if source is not None else set()
    if copied:
        db.add_all([RolePermission(role_id=role.id, permission_key=key) for key in sorted(copied)])

    _audit(
        db,
        request,
        current,
        action_code="role.create",
        object_type="role",
        object_id=str(role.id),
        object_name=role.name,
        detail_summary=f"创建角色 {role.name}",
        after={
            "code": role.code,
            "name": role.name,
            "data_scope": role.data_scope,
            "permissions": len(copied),
            "copy_from": source.code if source is not None else None,
        },
    )
    db.commit()
    db.refresh(role)
    return _detail(db, role)


def update_role(
    db: Session, request: Request, current: CurrentUser, role_id: int, payload: RoleUpdate
) -> RoleDetail:
    role = _role_or_404(db, role_id)
    before: dict[str, object] = {}
    after: dict[str, object] = {}
    if payload.name is not None:
        name = payload.name.strip()
        if name != role.name:
            before["name"] = role.name
            after["name"] = name
            role.name = name
    if payload.description is not None:
        description = payload.description.strip() or None
        if description != role.description:
            before["description"] = role.description
            after["description"] = description
            role.description = description

    if after:
        role.updated_by = current.id
        _audit(
            db,
            request,
            current,
            action_code="role.update",
            object_type="role",
            object_id=str(role.id),
            object_name=role.name,
            detail_summary=f"编辑角色 {role.name}",
            before=before,
            after=after,
        )
    db.commit()
    db.refresh(role)
    return _detail(db, role)


def update_permissions(
    db: Session,
    request: Request,
    current: CurrentUser,
    role_id: int,
    payload: PermissionUpdate,
) -> RoleDetail:
    role = _role_or_404(db, role_id)
    if role.code == ADMIN_CODE:
        # 管理员角色固定 42 项 + all，不允许通过接口修改（§4.3）。
        raise AppError(MSG_ADMIN_FIXED, code=40301, status_code=403)

    next_keys = _validate_granted_keys(payload.granted_keys)
    # 只比对/重建业务权限：system.* 不在 55 项矩阵内，保存矩阵不得连带删除（§4.1/§5.3）。
    previous_keys = _stored_keys(db, role.id).intersection(APPLICABLE_KEYS)
    previous_scope = role.data_scope

    db.execute(
        delete(RolePermission).where(
            RolePermission.role_id == role.id,
            RolePermission.permission_key.in_(APPLICABLE_KEYS),
        )
    )
    if next_keys:
        db.add_all(
            [RolePermission(role_id=role.id, permission_key=key) for key in sorted(next_keys)]
        )
    role.data_scope = payload.data_scope.value
    role.updated_by = current.id

    added = sorted(next_keys - previous_keys)
    removed = sorted(previous_keys - next_keys)
    if added or removed or previous_scope != role.data_scope:
        _audit(
            db,
            request,
            current,
            action_code="role.permission.update",
            object_type="role",
            object_id=str(role.id),
            object_name=role.name,
            detail_summary=(
                f"修改权限 {role.name}：授予 {len(next_keys)} 项，"
                f"数据范围 {_scope_label(previous_scope)} → {_scope_label(role.data_scope)}"
            ),
            before={
                "granted_count": len(previous_keys),
                "data_scope": previous_scope,
                "added": [permission_label(key) for key in added],
                "removed": [permission_label(key) for key in removed],
            },
            after={
                "granted_count": len(next_keys),
                "data_scope": role.data_scope,
                "added": [permission_label(key) for key in added],
                "removed": [permission_label(key) for key in removed],
            },
        )
    db.commit()
    db.refresh(role)
    return _detail(db, role)


def delete_role(db: Session, request: Request, current: CurrentUser, role_id: int) -> None:
    role = _role_or_404(db, role_id)
    # 内置保护优先于成员占用，避免“内置角色因有成员而返回 409”的歧义（§4.5）。
    if role.is_builtin:
        raise AppError(MSG_BUILTIN_DELETE, code=40301, status_code=403)
    members = db.scalar(
        select(func.count()).select_from(UserRole).where(UserRole.role_id == role.id)
    )
    if members:
        raise AppError(MSG_ROLE_IN_USE, code=40903, status_code=409)

    snapshot: dict[str, object] = {
        "code": role.code,
        "name": role.name,
        "data_scope": role.data_scope,
        "granted_count": len(_stored_keys(db, role.id)),
    }
    db.execute(delete(RolePermission).where(RolePermission.role_id == role.id))
    db.execute(delete(UserRole).where(UserRole.role_id == role.id))
    db.delete(role)
    _audit(
        db,
        request,
        current,
        action_code="role.delete",
        object_type="role",
        object_id=str(role_id),
        object_name=role.name,
        detail_summary=f"删除角色 {role.name}",
        before=snapshot,
    )
    db.commit()


def remove_member(
    db: Session, request: Request, current: CurrentUser, role_id: int, user_id: int
) -> RemoveMemberResponse:
    """移除成员：与 PUT /users/{id}/roles 共用最后管理员守卫（§5.3）。"""
    role = _role_or_404(db, role_id)
    if not 1 <= user_id <= 2_147_483_647:
        raise AppError("用户不存在", code=40401, status_code=404)
    user = db.get(User, user_id)
    if user is None:
        raise AppError("用户不存在", code=40401, status_code=404)
    link = db.get(UserRole, {"user_id": user.id, "role_id": role.id})
    if link is None:
        raise AppError(MSG_MEMBER_NOT_FOUND, code=40401, status_code=404)
    if user.id == current.id:
        raise AppError(
            "不能移除自己的角色",
            code=42201,
            status_code=422,
            field_errors={"user_id": "不能移除自己的角色"},
        )

    if role.code == ADMIN_CODE:
        _assert_last_admin_survives(db, removed_user_id=user.id)

    db.delete(link)
    _revoke_sessions(db, user.id)
    db.flush()
    remaining = db.scalar(
        select(func.count()).select_from(UserRole).where(UserRole.role_id == role.id)
    )
    _audit(
        db,
        request,
        current,
        action_code="role.member.remove",
        object_type="role_member",
        object_id=str(user.id),
        object_name=role.name,
        detail_summary=f"从「{role.name}」移除成员 {user.name}",
        before={"role": role.code, "user": user.account},
    )
    db.commit()
    return RemoveMemberResponse(ok=True, member_count=remaining or 0)


__all__ = [
    "DATA_SCOPE_LABELS",
    "create_role",
    "delete_role",
    "remove_member",
    "update_permissions",
    "update_role",
]
