"""角色与权限路由（阶段 4 §5.2）。"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, ensure_permission, require_permission
from app.core.db import get_db
from app.schemas.role import (
    PermissionCatalog,
    PermissionUpdate,
    RemoveMemberResponse,
    RoleCreate,
    RoleDetail,
    RoleListResponse,
    RoleMemberList,
    RoleUpdate,
)
from app.schemas.user import AssignableRole
from app.services import roles as role_service
from app.services import users as user_service

router = APIRouter(tags=["roles"])

DbDep = Annotated[Session, Depends(get_db)]


@router.get(
    "/permissions",
    response_model=PermissionCatalog,
    summary="业务权限字典",
    dependencies=[Depends(require_permission("system.role.view"))],
)
def read_permissions() -> PermissionCatalog:
    return role_service.permission_catalog()


@router.get(
    "/roles",
    response_model=RoleListResponse | list[AssignableRole],
    summary="角色列表（scope=assignable 返回分配用轻量列表）",
)
def read_roles(
    current: CurrentUserDep,
    db: DbDep,
    scope: Annotated[str, Query(pattern="^(full|assignable)$")] = "full",
) -> RoleListResponse | list[AssignableRole]:
    if scope == "assignable":
        # 用户抽屉需要该列表，权限落在用户查看上（§5.2）。
        ensure_permission(current, "system.user.view")
        return user_service.list_assignable_roles(db, current)
    ensure_permission(current, "system.role.view")
    return role_service.list_roles(db)


@router.post(
    "/roles",
    response_model=RoleDetail,
    status_code=status.HTTP_201_CREATED,
    summary="新建角色",
    dependencies=[Depends(require_permission("system.role.create"))],
)
def create_role(
    payload: RoleCreate, request: Request, current: CurrentUserDep, db: DbDep
) -> RoleDetail:
    return role_service.create_role(db, request, current, payload)


@router.get(
    "/roles/{role_id}",
    response_model=RoleDetail,
    summary="角色详情",
    dependencies=[Depends(require_permission("system.role.view"))],
)
def read_role(role_id: int, current: CurrentUserDep, db: DbDep) -> RoleDetail:
    return role_service.get_role(db, role_id)


@router.patch(
    "/roles/{role_id}",
    response_model=RoleDetail,
    summary="编辑角色信息",
    dependencies=[Depends(require_permission("system.role.update"))],
)
def update_role(
    role_id: int, payload: RoleUpdate, request: Request, current: CurrentUserDep, db: DbDep
) -> RoleDetail:
    return role_service.update_role(db, request, current, role_id, payload)


@router.put(
    "/roles/{role_id}/permissions",
    response_model=RoleDetail,
    summary="保存权限与数据范围",
    dependencies=[Depends(require_permission("system.role.update"))],
)
def update_role_permissions(
    role_id: int, payload: PermissionUpdate, request: Request, current: CurrentUserDep, db: DbDep
) -> RoleDetail:
    return role_service.update_permissions(db, request, current, role_id, payload)


@router.delete(
    "/roles/{role_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="删除角色",
    dependencies=[Depends(require_permission("system.role.delete"))],
)
def delete_role(role_id: int, request: Request, current: CurrentUserDep, db: DbDep) -> Response:
    role_service.delete_role(db, request, current, role_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/roles/{role_id}/members",
    response_model=RoleMemberList,
    summary="角色成员",
    dependencies=[Depends(require_permission("system.role.view"))],
)
def read_role_members(
    role_id: int,
    current: CurrentUserDep,
    db: DbDep,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1)] = 9,
) -> RoleMemberList:
    return role_service.list_role_members(db, role_id, page=page, page_size=min(page_size, 100))


@router.delete(
    "/roles/{role_id}/members/{user_id}",
    response_model=RemoveMemberResponse,
    summary="移除角色成员",
    dependencies=[Depends(require_permission("system.user.update"))],
)
def remove_role_member(
    role_id: int, user_id: int, request: Request, current: CurrentUserDep, db: DbDep
) -> RemoveMemberResponse:
    return role_service.remove_member(db, request, current, role_id, user_id)
