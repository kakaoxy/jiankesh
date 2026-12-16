"""财务订单模块路由（049）：仅做参数/权限/响应转换，业务编排全部在 services.finance。"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_permission
from app.core.db import get_db
from app.schemas.finance import (
    FinanceAdvanceFilter,
    FinanceAdvanceSubsidyRequest,
    FinanceAdvanceSubsidyResponse,
    FinanceBankSettlementsResponse,
    FinanceCostFilter,
    FinanceEmployeeSettlementsResponse,
    FinanceExportScope,
    FinanceOrderDetailResponse,
    FinanceOrderListResponse,
    FinanceOrderTab,
    FinanceReminderSettingsUpdate,
    FinanceRemindersResponse,
    FinanceReminderSummary,
    FinanceRiskFilter,
    FinanceSelectableIdsResponse,
)
from app.services import finance as finance_service
from app.services.finance.export import XLSX_MEDIA_TYPE, ExportFile
from app.services.finance.orders import FinanceOrderFilters

router = APIRouter(prefix="/finance", tags=["finance"])

DbDep = Annotated[Session, Depends(get_db)]
# 049 §3/§6：所有 /finance/* 端点（含 GET 导出与写操作）统一只认 finance.order.view。
FINANCE_ACCESS = [Depends(require_permission("finance.order.view"))]
_XLSX_RESPONSES = {
    200: {
        "description": "财务订单 xlsx 文件",
        "content": {XLSX_MEDIA_TYPE: {"schema": {"type": "string", "format": "binary"}}},
    }
}


def _filters(
    *,
    tab: FinanceOrderTab,
    q: str | None,
    bank_id: int | None,
    risk: FinanceRiskFilter,
    cost: FinanceCostFilter,
    advance: FinanceAdvanceFilter,
) -> FinanceOrderFilters:
    return FinanceOrderFilters(tab=tab, q=q, bank_id=bank_id, risk=risk, cost=cost, advance=advance)


def _file_response(file: ExportFile) -> Response:
    return Response(
        content=file.content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": file.content_disposition},
    )


@router.get("/orders", response_model=FinanceOrderListResponse, dependencies=FINANCE_ACCESS)
def list_finance_orders(
    db: DbDep,
    tab: FinanceOrderTab = "all",
    q: Annotated[str | None, Query(max_length=64)] = None,
    bank_id: Annotated[int | None, Query(ge=1)] = None,
    risk: FinanceRiskFilter = "all",
    cost: FinanceCostFilter = "all",
    advance: FinanceAdvanceFilter = "all",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 8,
) -> FinanceOrderListResponse:
    filters = _filters(tab=tab, q=q, bank_id=bank_id, risk=risk, cost=cost, advance=advance)
    return finance_service.list_orders(db, filters, page=page, page_size=page_size)


@router.get(
    "/orders/selectable-ids",
    response_model=FinanceSelectableIdsResponse,
    dependencies=FINANCE_ACCESS,
)
def list_finance_selectable_ids(
    db: DbDep,
    tab: FinanceOrderTab = "all",
    q: Annotated[str | None, Query(max_length=64)] = None,
    bank_id: Annotated[int | None, Query(ge=1)] = None,
    risk: FinanceRiskFilter = "all",
    cost: FinanceCostFilter = "all",
    advance: FinanceAdvanceFilter = "all",
) -> FinanceSelectableIdsResponse:
    filters = _filters(tab=tab, q=q, bank_id=bank_id, risk=risk, cost=cost, advance=advance)
    return finance_service.selectable_ids(db, filters)


@router.get(
    "/orders/export",
    response_class=Response,
    responses=_XLSX_RESPONSES,
    dependencies=FINANCE_ACCESS,
)
def export_finance_orders(
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    tab: FinanceOrderTab = "all",
    q: Annotated[str | None, Query(max_length=64)] = None,
    bank_id: Annotated[int | None, Query(ge=1)] = None,
    risk: FinanceRiskFilter = "all",
    cost: FinanceCostFilter = "all",
    advance: FinanceAdvanceFilter = "all",
    scope: FinanceExportScope = "filtered",
    ids: Annotated[str | None, Query()] = None,
) -> Response:
    filters = _filters(tab=tab, q=q, bank_id=bank_id, risk=risk, cost=cost, advance=advance)
    file = finance_service.export_orders(db, current, request, filters, scope=scope, ids_raw=ids)
    return _file_response(file)


@router.post(
    "/orders/advance-subsidy",
    response_model=FinanceAdvanceSubsidyResponse,
    dependencies=FINANCE_ACCESS,
)
def update_finance_advance_subsidy(
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: FinanceAdvanceSubsidyRequest,
) -> FinanceAdvanceSubsidyResponse:
    return finance_service.update_advance_subsidy(db, current, request, payload)


@router.get(
    "/orders/{finance_order_id}",
    response_model=FinanceOrderDetailResponse,
    dependencies=FINANCE_ACCESS,
)
def get_finance_order(db: DbDep, finance_order_id: int) -> FinanceOrderDetailResponse:
    return finance_service.get_order_detail(db, finance_order_id)


@router.get(
    "/orders/{finance_order_id}/export",
    response_class=Response,
    responses=_XLSX_RESPONSES,
    dependencies=FINANCE_ACCESS,
)
def export_finance_order_detail(
    finance_order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> Response:
    file = finance_service.export_order_detail(db, current, request, finance_order_id)
    return _file_response(file)


@router.post(
    "/orders/{finance_order_id}/receipts",
    response_model=FinanceOrderDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=FINANCE_ACCESS,
)
def create_finance_receipt(
    finance_order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    received_date: Annotated[date, Form()],
    item_keys: Annotated[list[str] | None, Form()] = None,
    remark: Annotated[str | None, Form(max_length=200)] = None,
    voucher: Annotated[UploadFile | None, File()] = None,
) -> FinanceOrderDetailResponse:
    return finance_service.create_receipt(
        db,
        current,
        request,
        finance_order_id,
        item_keys=item_keys or [],
        received_date=received_date,
        remark=remark,
        voucher=voucher,
    )


@router.post(
    "/orders/{finance_order_id}/payments",
    response_model=FinanceOrderDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=FINANCE_ACCESS,
)
def create_finance_payment(
    finance_order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    amount: Annotated[str, Form()],
    paid_date: Annotated[date, Form()],
    remark: Annotated[str | None, Form(max_length=200)] = None,
    voucher: Annotated[UploadFile | None, File()] = None,
) -> FinanceOrderDetailResponse:
    return finance_service.create_payment(
        db,
        current,
        request,
        finance_order_id,
        amount=amount,
        paid_date=paid_date,
        remark=remark,
        voucher=voucher,
    )


@router.get(
    "/settlements/bank",
    response_model=FinanceBankSettlementsResponse,
    dependencies=FINANCE_ACCESS,
)
def get_bank_settlements(db: DbDep) -> FinanceBankSettlementsResponse:
    return finance_service.list_bank_settlements(db)


@router.get(
    "/settlements/employees",
    response_model=FinanceEmployeeSettlementsResponse,
    dependencies=FINANCE_ACCESS,
)
def get_employee_settlements(db: DbDep) -> FinanceEmployeeSettlementsResponse:
    return finance_service.list_employee_settlements(db)


@router.get(
    "/reminders",
    response_model=FinanceRemindersResponse,
    dependencies=FINANCE_ACCESS,
)
def get_finance_reminders(db: DbDep) -> FinanceRemindersResponse:
    return finance_service.build_reminders(db)


@router.get(
    "/reminders/summary",
    response_model=FinanceReminderSummary,
    dependencies=FINANCE_ACCESS,
)
def get_finance_reminder_summary(db: DbDep) -> FinanceReminderSummary:
    return finance_service.reminder_summary(db)


@router.put(
    "/reminders/settings",
    response_model=FinanceRemindersResponse,
    dependencies=FINANCE_ACCESS,
)
def update_finance_reminder_settings(
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: FinanceReminderSettingsUpdate,
) -> FinanceRemindersResponse:
    return finance_service.update_reminder_settings(db, current, request, payload)
