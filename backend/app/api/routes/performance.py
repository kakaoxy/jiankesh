"""绩效佣金路由：所有接口与财务页一致，仅认 finance.order.view。"""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_permission
from app.core.db import get_db
from app.schemas.performance import (
    PerformanceCalculationResponse,
    PerformanceDebtDetailResponse,
    PerformanceHistoryResponse,
    PerformanceManagerUpdateRequest,
    PerformanceOverviewResponse,
    PerformancePendingResponse,
    PerformancePreviewRequest,
    PerformancePreviewResponse,
    PerformanceReceiptBatchesResponse,
    PerformanceRulesResponse,
    PerformanceRuleUpdateRequest,
    PerformanceSettlementConfirmRequest,
    PerformanceSettlementResponse,
)
from app.services.performance import details as performance_details
from app.services.performance import planning as performance_planning
from app.services.performance import queries as performance_queries
from app.services.performance import rules as performance_rules
from app.services.performance import writes as performance_writes

router = APIRouter(
    prefix="/performance",
    tags=["performance"],
    dependencies=[Depends(require_permission("finance.order.view"))],
)


@router.get("/overview", response_model=PerformanceOverviewResponse)
def get_performance_overview(
    db: Annotated[Session, Depends(get_db)],
    employee_id: Annotated[int | None, Query()] = None,
) -> PerformanceOverviewResponse:
    return performance_queries.get_overview(db, employee_id=employee_id)


@router.get("/pending", response_model=PerformancePendingResponse)
def get_performance_pending(
    db: Annotated[Session, Depends(get_db)],
    employee_id: Annotated[int | None, Query()] = None,
    month: Annotated[str | None, Query()] = None,
    batch_key: Annotated[str | None, Query()] = None,
) -> PerformancePendingResponse:
    return performance_queries.get_pending(
        db, employee_id=employee_id, month=month, batch_key=batch_key
    )


@router.post("/settlements/preview", response_model=PerformancePreviewResponse)
def preview_performance_settlement(
    payload: PerformancePreviewRequest,
    db: Annotated[Session, Depends(get_db)],
) -> PerformancePreviewResponse:
    return performance_planning.get_preview(db, payload.selected_keys)


@router.post(
    "/settlements",
    response_model=PerformanceSettlementResponse,
    status_code=status.HTTP_201_CREATED,
)
def confirm_performance_settlement(
    payload: PerformanceSettlementConfirmRequest,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> PerformanceSettlementResponse:
    return performance_writes.confirm_settlement(db, current, request, payload, idempotency_key)


@router.get("/history", response_model=PerformanceHistoryResponse)
def get_performance_history(
    db: Annotated[Session, Depends(get_db)],
    employee_id: Annotated[int | None, Query()] = None,
    month: Annotated[str | None, Query()] = None,
) -> PerformanceHistoryResponse:
    return performance_details.get_history(db, employee_id=employee_id, month=month)


@router.get("/adjustments/debts/{person_id}", response_model=PerformanceDebtDetailResponse)
def get_performance_debt(
    person_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> PerformanceDebtDetailResponse:
    return performance_details.get_debt_detail(db, person_id)


@router.get("/orders/{order_id}/calculation", response_model=PerformanceCalculationResponse)
def get_performance_calculation(
    order_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> PerformanceCalculationResponse:
    return performance_details.get_calculation(db, order_id)


@router.get("/receipt-batches", response_model=PerformanceReceiptBatchesResponse)
def get_performance_receipt_batches(
    db: Annotated[Session, Depends(get_db)],
) -> PerformanceReceiptBatchesResponse:
    return performance_details.get_receipt_batches(db)


@router.get("/rules", response_model=PerformanceRulesResponse)
def get_performance_rules(
    db: Annotated[Session, Depends(get_db)],
    month: Annotated[str | None, Query()] = None,
) -> PerformanceRulesResponse:
    return performance_rules.get_rules(db, month=month)


@router.put("/rules/{effective_month}", response_model=PerformanceRulesResponse)
def save_performance_rule(
    effective_month: str,
    payload: PerformanceRuleUpdateRequest,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
) -> PerformanceRulesResponse:
    return performance_writes.save_rule_version(db, current, request, effective_month, payload)


@router.put("/managers/{month}", response_model=PerformanceRulesResponse)
def save_performance_manager(
    month: str,
    payload: PerformanceManagerUpdateRequest,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
) -> PerformanceRulesResponse:
    return performance_writes.save_manager(db, current, request, month, payload)
