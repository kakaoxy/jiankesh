"""放款登记：按放款商贷额重算返佣。"""

from datetime import UTC, datetime
from decimal import Decimal

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import FinanceOrder
from app.schemas.order import OrderDisbursement, OrderResponse
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.orders.commands.loan_split import resolve_loan_split
from app.services.orders.common import (
    _decimal_text,
    add_event,
    ensure_order_writable,
    order_or_404,
    order_snapshot,
    record_order_audit,
    sales_view_for_response,
    serialize_order,
)
from app.services.orders.lifecycle import OrderAction, assert_action
from app.services.orders.sales_policy import compute_legacy_sales_policy_amount


def register_disbursement(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderDisbursement,
    request: Request,
) -> OrderResponse:
    """放款登记：金额允许与审批金额不一致（须勾选已核对），并按放款商贷额重算返佣。"""
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    assert_action(db, order, OrderAction.DISBURSE)
    if order.approval_result != "approved":
        raise AppError("审批未通过，不能登记放款", code=40930, status_code=409)
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order.id))
    if finance is None:
        raise AppError("财务订单不存在，请检查签单确认", code=40930, status_code=409)
    if payload.disbursement_date > today_shanghai():
        raise AppError(
            "放款日期不能晚于今天",
            code=42231,
            status_code=422,
            field_errors={"disbursement_date": "放款日期不能晚于今天"},
        )
    if order.approval_date is not None and payload.disbursement_date < order.approval_date:
        raise AppError(
            "放款日期不能早于审批通过日期",
            code=42238,
            status_code=422,
            field_errors={"disbursement_date": "放款日期不能早于审批通过日期"},
        )
    disbursement_amount, disbursement_commercial, disbursement_fund = resolve_loan_split(
        order.loan_method,
        payload.disbursement_amount,
        payload.disbursement_commercial_amount,
        payload.disbursement_fund_amount,
        require_combo_split=order.loan_method == "组合贷",
    )
    assert disbursement_amount is not None
    if not payload.amount_consistent:
        raise AppError(
            "请勾选已核对放款金额与审批金额",
            code=42242,
            status_code=422,
            field_errors={"amount_consistent": "请勾选已核对放款金额与审批金额"},
        )

    # 033 M1：返佣以放款商贷额结算（纯商贷=放款总额，组合贷=放款商贷部分，纯公积金=0）。
    # 沿用签单锁定的政策明细与既有单一算法，仅更换基数，不新增第二套公式（C3）。
    policy_rate = order.sales_policy_rate
    policy_base_before: Decimal | None = None
    policy_base: Decimal | None = None
    if policy_rate is not None:
        if order.loan_method == "公积金":
            policy_base_before = Decimal("0")
        elif order.commercial_loan_amount is not None:
            policy_base_before = order.commercial_loan_amount
        else:
            policy_base_before = order.loan_amount
        if order.loan_method == "公积金":
            policy_base = Decimal("0")
        elif disbursement_commercial is not None:
            policy_base = disbursement_commercial
        else:
            policy_base = disbursement_amount

    now = datetime.now(UTC)
    before = {**order_snapshot(order), "finance_status": finance.status}
    if policy_rate is not None:
        before["sales_policy_amount_base"] = _decimal_text(policy_base_before)
        before["sales_policy_amount_base_source"] = "签单商贷额"
    order.stage = "disbursed"
    order.disbursement_date = payload.disbursement_date
    order.disbursement_amount = disbursement_amount
    order.disbursement_commercial_amount = disbursement_commercial
    order.disbursement_fund_amount = disbursement_fund
    order.disbursement_note = payload.disbursement_note
    order.disbursed_at = now
    order.updated_by = current.id
    order.updated_by_name = current.name
    if policy_rate is not None:
        assert policy_base is not None
        # 旧已签单订单可能锁定过员工端对公补贴；保留旧值，避免本次口径调整追溯改变应付。
        order.sales_policy_amount = compute_legacy_sales_policy_amount(
            policy_base,
            policy_rate,
            order.sales_pub_subsidy_rate if order.sales_pub_subsidy else None,
            stage_mode=order.sales_stage_mode,
            stage_value=order.sales_stage_value,
            special_mode=order.sales_special_mode,
            special_value=order.sales_special_value,
        )
    finance.status = "disbursed"
    finance.disbursed_at = now
    finance.archive_ready = order.business_confirm == "confirmed"

    add_event(
        db,
        order,
        "disbursed",
        "放款登记",
        description=f"放款金额 {disbursement_amount} 元",
        actor=current,
    )
    after = {
        **order_snapshot(order),
        "finance_status": finance.status,
        "disbursement_amount": str(disbursement_amount),
    }
    if policy_rate is not None:
        after["sales_policy_amount_base"] = _decimal_text(policy_base)
        after["sales_policy_amount_base_source"] = "放款商贷额"
    record_order_audit(
        db,
        request,
        current,
        "order.disbursement",
        order,
        "放款登记",
        before=before,
        after=after,
    )
    db.commit()
    db.refresh(order)
    return serialize_order(
        db, order, sales_view=sales_view_for_response(order, current), current=current
    )
