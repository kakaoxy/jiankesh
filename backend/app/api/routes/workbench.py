"""工作台路由（058 §5）：只做参数 / 权限 / 响应转换，计算与查询在 services.workbench。"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_password_changed, require_permission
from app.core.db import get_db
from app.schemas.workbench import (
    WorkbenchFinanceResponse,
    WorkbenchGroupCreate,
    WorkbenchGroupsResponse,
    WorkbenchGroupUpdate,
    WorkbenchSigningResponse,
)
from app.services.workbench import finance as finance_service
from app.services.workbench import groups as groups_service
from app.services.workbench import signing as signing_service

router = APIRouter(prefix="/workbench", tags=["workbench"])

DbDep = Annotated[Session, Depends(get_db)]
FINANCE_ACCESS = [Depends(require_permission("finance.order.view"))]


@router.get("/signing", response_model=WorkbenchSigningResponse)
def get_workbench_signing(
    db: DbDep,
    current: CurrentUserDep,
    month: Annotated[str | None, Query()] = None,
) -> WorkbenchSigningResponse:
    require_password_changed(current)
    return signing_service.get_signing(db, current, month)


@router.get(
    "/finance",
    response_model=WorkbenchFinanceResponse,
    dependencies=FINANCE_ACCESS,
)
def get_workbench_finance(
    db: DbDep,
    month: Annotated[str | None, Query()] = None,
) -> WorkbenchFinanceResponse:
    return finance_service.get_finance(db, month)


@router.get(
    "/groups",
    response_model=WorkbenchGroupsResponse,
    dependencies=FINANCE_ACCESS,
)
def list_workbench_groups(db: DbDep) -> WorkbenchGroupsResponse:
    return groups_service.get_groups(db)


@router.post(
    "/groups",
    response_model=WorkbenchGroupsResponse,
    dependencies=FINANCE_ACCESS,
)
def create_workbench_group(
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: WorkbenchGroupCreate,
) -> WorkbenchGroupsResponse:
    return groups_service.create_group(db, current, request, payload)


@router.patch(
    "/groups/{group_id}",
    response_model=WorkbenchGroupsResponse,
    dependencies=FINANCE_ACCESS,
)
def update_workbench_group(
    group_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: WorkbenchGroupUpdate,
) -> WorkbenchGroupsResponse:
    return groups_service.update_group(db, current, request, group_id, payload)


@router.delete(
    "/groups/{group_id}",
    response_model=WorkbenchGroupsResponse,
    dependencies=FINANCE_ACCESS,
)
def delete_workbench_group(
    group_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> WorkbenchGroupsResponse:
    return groups_service.delete_group(db, current, request, group_id)
