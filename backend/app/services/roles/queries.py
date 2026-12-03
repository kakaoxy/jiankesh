"""角色读操作：权限字典、角色列表、角色详情、成员分页。"""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.business_permissions import (
    ACTION_LABELS,
    ALL_ACTIONS,
    GROUPS,
    RESOURCES,
    is_applicable,
)
from app.core.security import mask_phone
from app.models.department import Department
from app.models.role import Role, UserRole
from app.models.user import User
from app.schemas.role import (
    PermissionCatalog,
    PermissionDefinition,
    PermissionGroup,
    PermissionResource,
    RoleDetail,
    RoleListResponse,
    RoleMember,
    RoleMemberList,
)
from app.services.roles.common import (
    _granted_keys,
    _member_counts,
    _member_total,
    _permission_states,
    _role_or_404,
    _summaries,
    _to_summary,
    _updated_by_names,
)


def permission_catalog() -> PermissionCatalog:
    """50 项定义按分组/资源组织；矩阵以此渲染，前端不硬编码（§4.1）。"""
    groups: list[PermissionGroup] = []
    for group_key, group_name in GROUPS:
        resources = [
            PermissionResource(
                resource=resource.resource,
                name=resource.name,
                group_key=group_key,
                group_name=group_name,
                permissions=[
                    PermissionDefinition(
                        key=resource.key(action),
                        label=f"{resource.name} {ACTION_LABELS[action]}",
                        action=action,
                        action_label=ACTION_LABELS[action],
                        applicable=is_applicable(resource.key(action)),
                    )
                    for action in ALL_ACTIONS
                ],
            )
            for resource in RESOURCES
            if resource.group_key == group_key
        ]
        groups.append(PermissionGroup(key=group_key, name=group_name, resources=resources))
    total = sum(len(resource.permissions) for group in groups for resource in group.resources)
    applicable_total = sum(
        1
        for group in groups
        for resource in group.resources
        for permission in resource.permissions
        if permission.applicable
    )
    return PermissionCatalog(total=total, applicable_total=applicable_total, groups=groups)


def list_roles(db: Session) -> RoleListResponse:
    """内置在前、自定义在后（§5.3）；成员数为各角色成员数，标题成员数为去重用户数。"""
    roles = list(db.scalars(select(Role).order_by(Role.is_builtin.desc(), Role.id)).all())
    return RoleListResponse(
        items=_summaries(db, roles),
        role_count=len(roles),
        member_total=_member_total(db),
    )


def get_role(db: Session, role_id: int) -> RoleDetail:
    role = _role_or_404(db, role_id)
    counts = _member_counts(db, [role.id])
    names = _updated_by_names(db, [role.updated_by])
    summary = _to_summary(
        role,
        member_count=counts.get(role.id, 0),
        updated_by_name=names.get(role.updated_by) if role.updated_by else None,
    )
    permissions = _permission_states(db, role)
    return RoleDetail(
        **summary.model_dump(),
        permissions=permissions,
        granted_count=len(_granted_keys(db, role)),
    )


def list_role_members(
    db: Session,
    role_id: int,
    *,
    page: int,
    page_size: int,
) -> RoleMemberList:
    _role_or_404(db, role_id)
    base = (
        select(User).join(UserRole, UserRole.user_id == User.id).where(UserRole.role_id == role_id)
    )
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    users = list(
        db.scalars(
            base.order_by(UserRole.created_at.desc(), User.id)
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    if not users:
        return RoleMemberList(items=[], total=total, page=page, page_size=page_size)

    department_ids = {user.department_id for user in users}
    departments = dict(
        db.execute(
            select(Department.id, Department.name).where(Department.id.in_(department_ids))
        ).all()
    )
    role_names: dict[int, list[str]] = {}
    rows = db.execute(
        select(UserRole.user_id, Role.name)
        .join(Role, Role.id == UserRole.role_id)
        .where(UserRole.user_id.in_([user.id for user in users]))
        .order_by(UserRole.user_id, Role.id)
    ).all()
    for row in rows:
        role_names.setdefault(row.user_id, []).append(row.name)

    items = [
        RoleMember(
            id=user.id,
            name=user.name,
            account=user.account,
            phone_masked=mask_phone(user.phone),
            department={"id": user.department_id, "name": departments.get(user.department_id, "")},
            status=user.status,
            last_login_at=user.last_login_at,
            roles=role_names.get(user.id, []),
        )
        for user in users
    ]
    return RoleMemberList(items=items, total=total, page=page, page_size=page_size)
