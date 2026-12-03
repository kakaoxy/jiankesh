from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_permission
from app.core.db import get_db
from app.schemas.user import (
    AssignableRole,
    DepartmentItem,
    PaginatedUsers,
    ResetPasswordResponse,
    UserCreate,
    UserFilter,
    UserResponse,
    UserRolesUpdate,
    UserStats,
    UserUpdate,
)
from app.services import users as user_service

router = APIRouter(tags=["users"])

DbDep = Annotated[Session, Depends(get_db)]


@router.get(
    "/users/stats",
    response_model=UserStats,
    summary="用户统计",
    dependencies=[Depends(require_permission("system.user.view"))],
)
def read_user_stats(current: CurrentUserDep, db: DbDep) -> UserStats:
    return user_service.user_stats(db, current)


@router.get(
    "/users",
    response_model=PaginatedUsers,
    summary="用户列表",
    dependencies=[Depends(require_permission("system.user.view"))],
)
def read_users(
    current: CurrentUserDep,
    db: DbDep,
    q: Annotated[str | None, Query(max_length=64)] = None,
    role: Annotated[str | None, Query(max_length=32)] = None,
    status_: Annotated[str | None, Query(alias="status", max_length=16)] = None,
    department: Annotated[int | None, Query()] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    # 超过上限按 100 处理，不报错（§5.3「超出最大值按 100」）。
    page_size: Annotated[int, Query(ge=1)] = 9,
) -> PaginatedUsers:
    filters = UserFilter(
        q=q,
        role=role,
        status=status_,
        department=department,
        page=page,
        page_size=page_size,
    )
    return user_service.list_users(db, current, filters)


@router.post(
    "/users",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="新建用户",
    dependencies=[Depends(require_permission("system.user.create"))],
)
def create_user(
    payload: UserCreate, request: Request, current: CurrentUserDep, db: DbDep
) -> UserResponse:
    return user_service.create_user(db, request, current, payload)


@router.post(
    "/users/export",
    summary="导出用户名单",
    dependencies=[Depends(require_permission("system.user.export"))],
)
def export_users(
    payload: UserFilter, request: Request, current: CurrentUserDep, db: DbDep
) -> Response:
    content, rows, filename = user_service.export_users(db, request, current, payload)
    # UTF-8 BOM 保证 Excel 直接打开不乱码（§5.6）。
    body = "\ufeff" + content
    return Response(
        content=body.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Rows": str(rows),
        },
    )


@router.get(
    "/users/{user_id}",
    response_model=UserResponse,
    summary="用户详情",
    dependencies=[Depends(require_permission("system.user.view"))],
)
def read_user(user_id: int, current: CurrentUserDep, db: DbDep) -> UserResponse:
    return user_service.get_user(db, current, user_id)


@router.patch(
    "/users/{user_id}",
    response_model=UserResponse,
    summary="编辑用户",
    dependencies=[Depends(require_permission("system.user.update"))],
)
def update_user(
    user_id: int, payload: UserUpdate, request: Request, current: CurrentUserDep, db: DbDep
) -> UserResponse:
    return user_service.update_user(db, request, current, user_id, payload)


@router.put(
    "/users/{user_id}/roles",
    response_model=UserResponse,
    summary="替换用户角色",
    dependencies=[Depends(require_permission("system.user.update"))],
)
def update_user_roles(
    user_id: int, payload: UserRolesUpdate, request: Request, current: CurrentUserDep, db: DbDep
) -> UserResponse:
    return user_service.update_user_roles(db, request, current, user_id, payload.role_ids)


@router.post(
    "/users/{user_id}/disable",
    response_model=UserResponse,
    summary="停用用户",
    dependencies=[Depends(require_permission("system.user.disable"))],
)
def disable_user(
    user_id: int, request: Request, current: CurrentUserDep, db: DbDep
) -> UserResponse:
    return user_service.set_user_enabled(db, request, current, user_id, enabled=False)


@router.post(
    "/users/{user_id}/enable",
    response_model=UserResponse,
    summary="启用用户",
    dependencies=[Depends(require_permission("system.user.disable"))],
)
def enable_user(user_id: int, request: Request, current: CurrentUserDep, db: DbDep) -> UserResponse:
    return user_service.set_user_enabled(db, request, current, user_id, enabled=True)


@router.post(
    "/users/{user_id}/reset-password",
    response_model=ResetPasswordResponse,
    summary="重置密码",
    dependencies=[Depends(require_permission("system.user.reset_password"))],
)
def reset_password(
    user_id: int, request: Request, current: CurrentUserDep, db: DbDep
) -> ResetPasswordResponse:
    return user_service.reset_user_password(db, request, current, user_id)


@router.get("/departments", response_model=list[DepartmentItem], summary="部门列表")
def read_departments(current: CurrentUserDep, db: DbDep) -> list[DepartmentItem]:
    return user_service.list_departments(db)


@router.get(
    "/roles",
    response_model=list[AssignableRole],
    summary="可分配角色",
    dependencies=[Depends(require_permission("system.user.view"))],
)
def read_assignable_roles(
    current: CurrentUserDep,
    db: DbDep,
    scope: Annotated[str, Query()] = "assignable",
) -> list[AssignableRole]:
    return user_service.list_assignable_roles(db, current)
