"""审批登记：审批通过后等待销售业务确认。"""

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.schemas.order import OrderApproval, OrderResponse
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.orders.commands.loan_split import resolve_loan_split
from app.services.orders.common import (
    add_event,
    ensure_order_writable,
    order_or_404,
    order_snapshot,
    record_order_audit,
    sales_view_for_response,
    serialize_order,
)
from app.services.orders.lifecycle import OrderAction, assert_action


def register_approval(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderApproval,
    request: Request,
) -> OrderResponse:
    """登记审批结果；审批通过后等待销售业务确认。"""
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    assert_action(db, order, OrderAction.REGISTER_APPROVAL)
    if order.approval_result == "approved":
        raise AppError("审批已登记通过，请勿重复提交", code=40930, status_code=409)
    if payload.approval_date > today_shanghai():
        raise AppError(
            "审批日期不能晚于今天",
            code=42231,
            status_code=422,
            field_errors={"approval_date": "审批日期不能晚于今天"},
        )
    if order.sign_date is not None and payload.approval_date < order.sign_date:
        raise AppError(
            "审批日期不能早于签单日期",
            code=42240,
            status_code=422,
            field_errors={"approval_date": "审批日期不能早于签单日期"},
        )
    approval_amount = payload.approval_amount
    approval_commercial = None
    approval_fund = None
    if payload.approval_result == "approved":
        approval_amount, approval_commercial, approval_fund = resolve_loan_split(
            order.loan_method,
            payload.approval_amount,
            payload.approval_commercial_amount,
            payload.approval_fund_amount,
            require_combo_split=order.loan_method == "组合贷",
        )
        if (
            order.contract_amount is not None
            and approval_amount is not None
            and approval_amount > order.contract_amount
        ):
            raise AppError(
                "审批金额不能大于合同价",
                code=42241,
                status_code=422,
                field_errors={"approval_amount": "审批金额不能大于合同价"},
            )

    before = order_snapshot(order)
    order.approval_date = payload.approval_date
    order.approval_result = payload.approval_result
    order.approval_bank_branch_id = payload.approval_bank_branch_id
    order.approval_bank_name = payload.approval_bank_name
    order.approval_bank_short = payload.approval_bank_short
    order.approval_amount = approval_amount
    order.approval_commercial_amount = approval_commercial
    order.approval_fund_amount = approval_fund
    order.disbursement_condition = payload.disbursement_condition
    order.approval_note = payload.approval_note
    order.business_confirm = "pending"
    order.business_confirm_reason = None
    order.business_confirmed_by = None
    order.business_confirmed_by_name = None
    order.business_confirmed_at = None
    order.updated_by = current.id
    order.updated_by_name = current.name

    title = "审批通过" if payload.approval_result == "approved" else "审批驳回"
    add_event(
        db,
        order,
        "approval",
        title,
        description=payload.approval_note,
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.approval",
        order,
        title,
        before=before,
        after=order_snapshot(order),
    )
    db.commit()
    db.refresh(order)
    return serialize_order(
        db, order, sales_view=sales_view_for_response(order, current), current=current
    )
