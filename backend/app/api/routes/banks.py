"""合作银行与政策路由：只做参数/权限/响应，业务在 services.banks。"""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import (
    CurrentUserDep,
    require_all_permissions,
    require_password_changed,
    require_permission,
)
from app.core.db import get_db
from app.schemas.bank import (
    BankCreate,
    BankOption,
    BankPolicyListResponse,
    BankResponse,
    BankRosterFilter,
    BankRosterResponse,
    BankUpdate,
    BranchCreate,
    BranchDetailResponse,
    BranchUpdate,
    PolicyPublishRequest,
    PolicyResolveResponse,
    PolicyVersionResponse,
)
from app.schemas.policy_view import BankPolicyViewItem
from app.services import banks as bank_service

router = APIRouter(tags=["banks"])

DbDep = Annotated[Session, Depends(get_db)]

# 查看名册/详情/政策与解析按 §8.2 需同时具备两个权限键。
VIEW = [Depends(require_all_permissions("bank.branch.view", "bank.policy.view"))]
OPTIONS_VIEW = [Depends(require_permission("order.appointment.create", "bank.branch.view"))]
POLICY_VIEW = [Depends(require_all_permissions("bank.branch.view", "bank.policy.view"))]
BRANCH_CREATE = [Depends(require_permission("bank.branch.create"))]
BRANCH_UPDATE = [Depends(require_permission("bank.branch.update"))]
POLICY_UPDATE = [Depends(require_permission("bank.policy.update"))]


@router.get("/banks/roster", response_model=BankRosterResponse, dependencies=VIEW)
def get_roster(
    db: DbDep,
    q: Annotated[str | None, Query(max_length=64)] = None,
    bank_id: int | None = None,
    staff: Literal["all", "has", "none"] = "all",
) -> BankRosterResponse:
    filters = BankRosterFilter(q=q, bank_id=bank_id, staff=staff)
    return bank_service.list_roster(db, filters)


@router.get("/banks/options", response_model=list[BankOption], dependencies=OPTIONS_VIEW)
def get_bank_options(db: DbDep) -> list[BankOption]:
    """报单/筛选用的启用银行下拉项；必须注册在 `/{bank_id}` 之前。"""
    return bank_service.list_bank_options(db)


@router.get("/banks/policy-view", response_model=list[BankPolicyViewItem])
def get_policy_view(db: DbDep, current: CurrentUserDep) -> list[BankPolicyViewItem]:
    """员工端银行政策裁剪视图（D12/D16）：按机构逐卡，不含公司端字段与机构全称。

    登录员工均可读；必须注册在 `/banks/{bank_id}` 之前。
    """
    require_password_changed(current)
    return bank_service.list_policy_view(db)


@router.post(
    "/banks/branches",
    response_model=BranchDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=BRANCH_CREATE,
)
def create_branch(
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: BranchCreate,
) -> BranchDetailResponse:
    return bank_service.create_branch(db, current, payload, request)


@router.get("/banks/branches/{branch_id}", response_model=BranchDetailResponse, dependencies=VIEW)
def get_branch(branch_id: int, db: DbDep) -> BranchDetailResponse:
    return bank_service.get_branch(db, branch_id)


@router.patch(
    "/banks/branches/{branch_id}",
    response_model=BranchDetailResponse,
    dependencies=BRANCH_UPDATE,
)
def update_branch(
    branch_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: BranchUpdate,
) -> BranchDetailResponse:
    return bank_service.update_branch(db, current, branch_id, payload, request)


@router.get(
    "/banks/branches/{branch_id}/policies",
    response_model=BankPolicyListResponse,
    dependencies=POLICY_VIEW,
)
def get_policies(branch_id: int, db: DbDep) -> BankPolicyListResponse:
    return bank_service.list_policies(db, branch_id)


@router.post(
    "/banks/branches/{branch_id}/policies",
    response_model=PolicyVersionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=POLICY_UPDATE,
)
def publish_policy(
    branch_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: PolicyPublishRequest,
) -> PolicyVersionResponse:
    return bank_service.publish_policy(db, current, branch_id, payload, request)


@router.get(
    "/banks/branches/{branch_id}/policies/resolve",
    response_model=PolicyResolveResponse,
    dependencies=POLICY_VIEW,
)
def resolve_policy(
    branch_id: int,
    sign_date: Annotated[date, Query(...)],
    db: DbDep,
    min_loan_amount: Annotated[Decimal | None, Query()] = None,
) -> PolicyResolveResponse:
    return bank_service.resolve_policy(db, branch_id, sign_date, min_loan_amount)


@router.post(
    "/banks",
    response_model=BankResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=BRANCH_CREATE,
)
def create_bank(
    request: Request, current: CurrentUserDep, db: DbDep, payload: BankCreate
) -> BankResponse:
    return bank_service.create_bank(db, current, payload, request)


@router.get("/banks/{bank_id}", response_model=BankResponse, dependencies=VIEW)
def get_bank(bank_id: int, db: DbDep) -> BankResponse:
    return bank_service.get_bank(db, bank_id)


@router.patch("/banks/{bank_id}", response_model=BankResponse, dependencies=BRANCH_UPDATE)
def update_bank(
    bank_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: BankUpdate,
) -> BankResponse:
    return bank_service.update_bank(db, current, bank_id, payload, request)
