"""信贷员路由：只做参数/权限/响应，业务在 services.loan_officers。"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_permission
from app.core.db import get_db
from app.schemas.loan_officer import (
    LoanOfficerCreate,
    LoanOfficerFilter,
    LoanOfficerResponse,
    LoanOfficerStats,
    LoanOfficerUpdate,
    PaginatedLoanOfficers,
)
from app.services import loan_officers as officer_service

router = APIRouter(tags=["loan-officers"])

DbDep = Annotated[Session, Depends(get_db)]

VIEW = [Depends(require_permission("bank.loan_officer.view"))]
CREATE = [Depends(require_permission("bank.loan_officer.create"))]
UPDATE = [Depends(require_permission("bank.loan_officer.update"))]


@router.get("/loan-officers", response_model=PaginatedLoanOfficers, dependencies=VIEW)
def list_officers(
    db: DbDep,
    q: Annotated[str | None, Query(max_length=64)] = None,
    bank_id: int | None = None,
    branch_id: int | None = None,
    status_filter: Annotated[Literal["all", "active", "left"], Query(alias="status")] = "all",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> PaginatedLoanOfficers:
    filters = LoanOfficerFilter(
        q=q,
        bank_id=bank_id,
        branch_id=branch_id,
        status=status_filter,
        page=page,
        page_size=page_size,
    )
    return officer_service.list_officers(db, filters)


@router.get("/loan-officers/stats", response_model=LoanOfficerStats, dependencies=VIEW)
def get_officer_stats(
    db: DbDep,
    q: Annotated[str | None, Query(max_length=64)] = None,
    bank_id: int | None = None,
    branch_id: int | None = None,
) -> LoanOfficerStats:
    return officer_service.officer_stats(
        db, LoanOfficerFilter(q=q, bank_id=bank_id, branch_id=branch_id)
    )


@router.get("/loan-officers/{officer_id}", response_model=LoanOfficerResponse, dependencies=VIEW)
def get_officer(officer_id: int, db: DbDep) -> LoanOfficerResponse:
    return officer_service.get_officer(db, officer_id)


@router.post(
    "/loan-officers",
    response_model=LoanOfficerResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=CREATE,
)
def create_officer(
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: LoanOfficerCreate,
) -> LoanOfficerResponse:
    return officer_service.create_officer(db, current, payload, request)


@router.patch(
    "/loan-officers/{officer_id}",
    response_model=LoanOfficerResponse,
    dependencies=UPDATE,
)
def update_officer(
    officer_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: LoanOfficerUpdate,
) -> LoanOfficerResponse:
    return officer_service.update_officer(db, current, officer_id, payload, request)
