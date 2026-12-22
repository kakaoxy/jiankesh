"""按揭订单路由：只做参数/权限/响应转换，业务编排全部在 services.orders。

权限口径见需求文档 §12.4：查看/报单/派单/办理分别复用现有权限键，
销售 scope 的裁剪由服务层完成，路由不查库。
"""

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request, status

from app.api.deps import CurrentUserDep, require_password_changed
from app.api.routes.order_attachments import router as attachment_router
from app.api.routes.order_deps import (
    APPOINTMENT_UPDATE,
    APPOINTMENT_VIEW,
    CASE_UPDATE,
    CREATE,
    DISPATCH,
    FOLLOW_UP_OPTIONS,
    SALES_ALLOCATION_UPDATE,
    SALES_OPTIONS,
    TRANSFER_WRITE,
    DbDep,
)
from app.schemas.merchant_ledger import (
    MerchantLedgerListResponse,
    MerchantLedgerPaymentCreate,
    MerchantLedgerResponse,
    MerchantLedgerUpdate,
)
from app.schemas.order import (
    OrderApproval,
    OrderBusinessConfirm,
    OrderCancelRequest,
    OrderCreate,
    OrderDisbursement,
    OrderDispatch,
    OrderFilter,
    OrderListResponse,
    OrderNumberPreview,
    OrderOption,
    OrderReassignmentCreate,
    OrderReassignmentResponse,
    OrderReassignmentReview,
    OrderResponse,
    OrderSalesAllocationUpdate,
    OrderSalesFieldsUpdate,
    OrderSignConfirm,
    OrderStatsResponse,
    Phase,
    TransferMaintenanceResponse,
    TransferMaintenanceUpdate,
)
from app.services import orders as order_service

router = APIRouter(prefix="/orders", tags=["orders"])


@router.get("", response_model=OrderListResponse)
def list_orders(
    db: DbDep,
    current: CurrentUserDep,
    stage: Literal["dispatch", "sign", "approval", "disbursed", "done", "cancelled"] | None = None,
    phase: Phase | None = None,
    tab: Literal["pending", "signed", "approval", "disbursed"] | None = None,
    keyword: Annotated[str | None, Query(max_length=64, pattern=r"^[^\x00-\x1f]*$")] = None,
    bank_branch_id: Annotated[int | None, Query(ge=1)] = None,
    follow_up_id: Annotated[int | None, Query(ge=1)] = None,
    only_assigned: bool = False,
    business_confirm: Literal["pending", "confirmed", "rejected"] | None = None,
    needs_confirm: bool = False,
    todo: bool = False,
    materials_missing: bool = False,
    scope: Literal["all", "sales", "ops"] | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 8,
) -> OrderListResponse:
    require_password_changed(current)
    filters = OrderFilter(
        stage=stage,
        phase=phase,
        tab=tab,
        keyword=keyword,
        bank_branch_id=bank_branch_id,
        follow_up_id=follow_up_id,
        only_assigned=only_assigned,
        business_confirm=business_confirm,
        needs_confirm=needs_confirm,
        todo=todo,
        materials_missing=materials_missing,
        scope=scope,
        page=page,
        page_size=page_size,
    )
    return order_service.list_orders(db, current, filters)


@router.get("/sales-options", response_model=list[OrderOption], dependencies=SALES_OPTIONS)
def list_sales_options(db: DbDep) -> list[OrderOption]:
    """预约/派单/签单共用的销售人候选；必须注册在 `/{key}` 之前。"""
    return order_service.list_sales_options(db)


@router.get("/follow-up-options", response_model=list[OrderOption], dependencies=FOLLOW_UP_OPTIONS)
def list_follow_up_options(db: DbDep) -> list[OrderOption]:
    """派单「跟单人/接待人」候选；只回 id/姓名，必须注册在 `/{key}` 之前。"""
    return order_service.list_follow_up_options(db)


@router.get("/stats", response_model=OrderStatsResponse)
def order_stats(
    db: DbDep,
    current: CurrentUserDep,
    stage: Literal["dispatch", "sign", "approval", "disbursed", "done", "cancelled"] | None = None,
    phase: Phase | None = None,
    tab: Literal["pending", "signed", "approval", "disbursed"] | None = None,
    keyword: Annotated[str | None, Query(max_length=64, pattern=r"^[^\x00-\x1f]*$")] = None,
    bank_branch_id: Annotated[int | None, Query(ge=1)] = None,
    follow_up_id: Annotated[int | None, Query(ge=1)] = None,
    only_assigned: bool = False,
    business_confirm: Literal["pending", "confirmed", "rejected"] | None = None,
    needs_confirm: bool = False,
    todo: bool = False,
    materials_missing: bool = False,
    scope: Literal["all", "sales", "ops"] | None = None,
) -> OrderStatsResponse:
    """看板统计；必须注册在 `/{key}` 之前，否则会被详情路由吞掉。"""
    require_password_changed(current)
    filters = OrderFilter(
        stage=stage,
        phase=phase,
        tab=tab,
        keyword=keyword,
        bank_branch_id=bank_branch_id,
        follow_up_id=follow_up_id,
        only_assigned=only_assigned,
        business_confirm=business_confirm,
        needs_confirm=needs_confirm,
        todo=todo,
        materials_missing=materials_missing,
        scope=scope,
    )
    return order_service.order_stats(db, current, filters)


@router.get("/next-number", response_model=OrderNumberPreview, dependencies=CASE_UPDATE)
def preview_next_number(
    db: DbDep,
    sign_date: Annotated[date, Query()],
) -> OrderNumberPreview:
    """签单确认编号建议值；必须注册在 `/{key}` 之前。"""
    return OrderNumberPreview(order_no=order_service.peek_order_no(db, sign_date))


@router.get(
    "/merchant-ledgers",
    response_model=MerchantLedgerListResponse,
    dependencies=APPOINTMENT_VIEW,
)
def list_merchant_ledgers(
    db: DbDep,
    current: CurrentUserDep,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> MerchantLedgerListResponse:
    """本人为销售人的订单账本列表（032 §5.8）；必须注册在 `/{key}` 之前。"""
    return order_service.list_merchant_ledgers(db, current, page, page_size)


@router.get("/{key}", response_model=OrderResponse)
def get_order(
    db: DbDep,
    current: CurrentUserDep,
    key: str,
    scope: Literal["sales", "ops"] | None = None,
) -> OrderResponse:
    """订单详情；`scope` 显式按报单/跟单工作台校验数据范围，缺省沿用既有口径。"""
    require_password_changed(current)
    return order_service.get_order_detail(db, current, key, scope=scope)


@router.post(
    "",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=CREATE,
)
def create_order(
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderCreate,
) -> OrderResponse:
    return order_service.create_order(db, current, payload, request)


@router.patch("/{order_id}/dispatch", response_model=OrderResponse, dependencies=DISPATCH)
def dispatch_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderDispatch,
) -> OrderResponse:
    return order_service.dispatch_order(db, current, order_id, payload, request)


@router.post("/{order_id}/sign-confirm", response_model=OrderResponse, dependencies=CASE_UPDATE)
def sign_confirm_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderSignConfirm,
) -> OrderResponse:
    return order_service.sign_confirm_order(db, current, order_id, payload, request)


@router.post("/{order_id}/approval", response_model=OrderResponse, dependencies=CASE_UPDATE)
def register_approval(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderApproval,
) -> OrderResponse:
    return order_service.register_approval(db, current, order_id, payload, request)


@router.post(
    "/{order_id}/business-confirm",
    response_model=OrderResponse,
    dependencies=APPOINTMENT_UPDATE,
)
def business_confirm_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderBusinessConfirm,
) -> OrderResponse:
    return order_service.business_confirm_order(db, current, order_id, payload, request)


@router.post("/{order_id}/disbursement", response_model=OrderResponse, dependencies=CASE_UPDATE)
def register_disbursement(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderDisbursement,
) -> OrderResponse:
    return order_service.register_disbursement(db, current, order_id, payload, request)


@router.post("/{order_id}/cancel", response_model=OrderResponse, dependencies=APPOINTMENT_UPDATE)
def cancel_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderCancelRequest,
) -> OrderResponse:
    return order_service.cancel_order(db, current, order_id, payload, request)


@router.post("/{order_id}/complete", response_model=OrderResponse, dependencies=CASE_UPDATE)
def complete_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> OrderResponse:
    return order_service.complete_order(db, current, order_id, request)


@router.get(
    "/{order_id}/merchant-ledger",
    response_model=MerchantLedgerResponse,
    dependencies=APPOINTMENT_VIEW,
)
def get_merchant_ledger(
    order_id: int, current: CurrentUserDep, db: DbDep
) -> MerchantLedgerResponse:
    """读取本人订单的商户账本；未建账返回空账本。"""
    return order_service.get_ledger(db, current, order_id)


@router.put(
    "/{order_id}/merchant-ledger",
    response_model=MerchantLedgerResponse,
    dependencies=APPOINTMENT_UPDATE,
)
def save_merchant_ledger(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: MerchantLedgerUpdate,
) -> MerchantLedgerResponse:
    """整单保存商户政策（点数/阶段/特别/手动调整）。"""
    return order_service.upsert_ledger(db, current, order_id, payload, request)


@router.post(
    "/{order_id}/merchant-ledger/payments",
    response_model=MerchantLedgerResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=APPOINTMENT_UPDATE,
)
def add_merchant_ledger_payment(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: MerchantLedgerPaymentCreate,
) -> MerchantLedgerResponse:
    """添加支付流水：只增不删改，校验 >0/2 位小数/不超过未付。"""
    return order_service.add_payment(
        db, current, order_id, payload.pay_date, payload.amount, request
    )


@router.patch(
    "/{order_id}/sales-fields",
    response_model=OrderResponse,
    dependencies=APPOINTMENT_UPDATE,
)
def update_sales_fields(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderSalesFieldsUpdate,
) -> OrderResponse:
    """销售详情页「买房情况/客户与资料」局部保存（仅本人、终态不可改）。"""
    return order_service.update_sales_fields(db, current, order_id, payload, request)


@router.put(
    "/{order_id}/sales-allocation",
    response_model=OrderResponse,
    dependencies=SALES_ALLOCATION_UPDATE,
)
def update_sales_allocation(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderSalesAllocationUpdate,
) -> OrderResponse:
    """财务维护第二销售人及贡献比例；锁定后拒绝。"""
    return order_service.update_sales_allocation(db, current, order_id, payload, request)


@router.post(
    "/{order_id}/personal-settlement",
    response_model=OrderResponse,
    dependencies=APPOINTMENT_UPDATE,
)
def mark_personal_settlement(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> OrderResponse:
    """销售个人结算确认：仅本人已放款订单可标，幂等、不可撤销。"""
    return order_service.mark_personal_settled(db, current, order_id, request)


@router.post(
    "/{order_id}/reassignments",
    response_model=OrderReassignmentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=CASE_UPDATE,
)
def request_reassignment(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderReassignmentCreate,
) -> OrderReassignmentResponse:
    return order_service.request_reassignment(db, current, order_id, payload, request)


@router.post(
    "/{order_id}/reassignments/{reassignment_id}/approve",
    response_model=OrderResponse,
    dependencies=DISPATCH,
)
def approve_reassignment(
    order_id: int,
    reassignment_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderReassignmentReview,
) -> OrderResponse:
    return order_service.review_reassignment(
        db, current, order_id, reassignment_id, payload, request, approve=True
    )


@router.post(
    "/{order_id}/reassignments/{reassignment_id}/reject",
    response_model=OrderResponse,
    dependencies=DISPATCH,
)
def reject_reassignment(
    order_id: int,
    reassignment_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderReassignmentReview,
) -> OrderResponse:
    return order_service.review_reassignment(
        db, current, order_id, reassignment_id, payload, request, approve=False
    )


# 附件上传/汇总/下载/删除集中在 `order_attachments.py`；此处按原注册位置挂载，保持路由顺序。
router.include_router(attachment_router)


@router.put(
    "/{order_id}/transfer-maintenance/{group}",
    response_model=TransferMaintenanceResponse,
    dependencies=TRANSFER_WRITE,
)
def save_transfer_maintenance(
    order_id: int,
    group: str,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: TransferMaintenanceUpdate,
) -> TransferMaintenanceResponse:
    """保存单组日期并返回完整维护快照；非法分组由服务层返回 422/42244。"""
    return order_service.save_group_date(db, current, order_id, group, payload, request)
