"""签单确认：编号、政策快照与财务订单在同一事务内生成。"""

from decimal import Decimal

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import FinanceOrder
from app.schemas.order import OrderResponse, OrderSignConfirm
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.orders.commands.loan_split import resolve_loan_split
from app.services.orders.common import (
    add_event,
    ensure_order_writable,
    order_or_404,
    order_snapshot,
    record_order_audit,
    resolve_agent,
    resolve_branch_officer,
    resolve_policy_snapshot,
    resolve_sales,
    resolve_store,
    resolve_user_name,
    sales_view_for_response,
    serialize_order,
)
from app.services.orders.lifecycle import OrderAction, assert_action
from app.services.orders.order_no import next_order_no, validate_manual_order_no
from app.services.orders.sales_policy import apply_sales_policy, resolve_sales_policy


def sign_confirm_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderSignConfirm,
    request: Request,
) -> OrderResponse:
    """签单确认：校验日期/政策，生成编号与政策快照，同一事务创建财务订单。"""
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    assert_action(db, order, OrderAction.SIGN_CONFIRM)
    from app.models import PerformanceOrderLock

    perf_locked = db.get(PerformanceOrderLock, order.id) is not None
    original_locked_inputs = (
        order.sales_id,
        order.secondary_sales_id,
        order.secondary_sales_contribution_percent,
        order.follow_up_id,
        order.receiver_id,
        order.sign_date,
    )
    existing_order_no = order.order_no
    if payload.sign_date > today_shanghai():
        raise AppError(
            "签单日期不能晚于今天",
            code=42231,
            status_code=422,
            field_errors={"sign_date": "签单日期不能晚于今天"},
        )
    contract_amount = payload.contract_amount or order.contract_amount
    if contract_amount is None or contract_amount <= 0:
        raise AppError(
            "合同价必须大于 0",
            code=42232,
            status_code=422,
            field_errors={"contract_amount": "合同价必须大于 0"},
        )
    loan_amount, commercial_amount, fund_amount = resolve_loan_split(
        payload.loan_method,
        payload.loan_amount,
        payload.commercial_loan_amount,
        payload.fund_loan_amount,
        require_combo_split=True,
    )
    assert loan_amount is not None
    if loan_amount > contract_amount:
        raise AppError(
            "按揭金额不能大于合同价",
            code=42232,
            status_code=422,
            field_errors={"loan_amount": "按揭金额不能大于合同价"},
        )

    branch_id = payload.bank_branch_id or order.bank_branch_id
    officer_id = payload.officer_id or order.officer_id
    branch, bank, officer = resolve_branch_officer(db, branch_id, officer_id)
    # 跟单人/接待人由派单确定，签单确认不可修改；这里只校验跟单人仍存在。
    if order.follow_up_id is None:
        raise AppError(
            "跟单人必填", code=42230, status_code=422, field_errors={"follow_up_id": "跟单人必填"}
        )
    _, follow_up_name = resolve_user_name(db, order.follow_up_id, "跟单人", "follow_up_id")

    store_id = order.store_id
    store_name = order.store_name
    agent_id = order.agent_id
    agent_name = order.agent_name
    sales_id = order.sales_id
    sales_name = order.sales_name
    if payload.sales_id is not None and payload.sales_id != order.sales_id:
        sales_id, sales_name = resolve_sales(db, current, payload.sales_id)
    if order.secondary_sales_id is not None and sales_id == order.secondary_sales_id:
        message = "该员工已是本单第二销售人，请先清除第二销售人分配后再更换报单人"
        raise AppError(message, code=42234, status_code=422, field_errors={"sales_id": message})
    if payload.store_id is not None and payload.store_id != order.store_id:
        store_id, store_name = resolve_store(db, payload.store_id, None, sales_id=sales_id)
        agent_id, agent_name = None, None
    elif store_id is not None:
        # 未改门店也要按最终销售人重校验“启用 + 归属”，避免历史不一致订单绕过。
        store_id, store_name = resolve_store(db, store_id, store_name, sales_id=sales_id)
    if payload.agent_id is not None:
        agent = resolve_agent(db, payload.agent_id, store_id)
        assert agent is not None
        agent_id, agent_name = agent.id, agent.name
    # 028：对接经纪人签单确认选填。未变化的现有经纪人不再重复校验停用/门店，
    # 避免跟单人因报单带出的历史经纪人不可用而无法签单；业务确认会再校验并必填。

    missing: list[tuple[str, str]] = []
    if store_id is None:
        missing.append(("store_id", "签单门店"))
    if sales_id is None:
        missing.append(("sales_id", "销售人"))
    if missing:
        raise AppError(
            f"签单前请补全：{'、'.join(label for _, label in missing)}",
            code=42230,
            status_code=422,
            field_errors={key: f"{label}必填" for key, label in missing},
        )

    # 销售政策在签单确认时解析并锁定：基数取商贷金额；纯公积金没有商贷金额，基数按 0，
    # 阶段/特别政策为按单固定金额，同样不参与，故纯公积金政策合计为 0。
    if payload.loan_method == "公积金":
        policy_base_amount = Decimal("0")
        sales_stage_applied = sales_special_applied = False
    else:
        policy_base_amount = (
            commercial_amount
            if payload.loan_method == "组合贷" and commercial_amount is not None
            else loan_amount
        )
        sales_stage_applied = payload.sales_stage_applied
        sales_special_applied = payload.sales_special_applied
    selection = resolve_sales_policy(
        db,
        branch_id=branch.id,
        policy_date=payload.sign_date,
        loan_amount=policy_base_amount,
        side=payload.sales_policy_side,
        stage_applied=sales_stage_applied,
        special_applied=sales_special_applied,
    )
    # 审计 before 必须在任何订单字段写入（含 apply_sales_policy 清空历史补贴）之前取。
    before = {
        **order_snapshot(order),
        "store_id": order.store_id,
        "agent_id": order.agent_id,
        "sales_id": order.sales_id,
    }
    apply_sales_policy(order, selection)
    snapshot = resolve_policy_snapshot(db, order, branch.id, payload.sign_date, policy_base_amount)
    year_month = payload.sign_date.strftime("%Y%m")
    if existing_order_no and payload.order_no and payload.order_no != existing_order_no:
        raise AppError("订单编号已生成，不可修改", code=40933, status_code=409)
    order_no = existing_order_no or (
        validate_manual_order_no(db, order, payload.order_no, year_month)
        if payload.order_no
        else next_order_no(db, year_month)
    )
    cost_amount = payload.cost_amount or Decimal("0")

    order.order_no = order_no
    order.finance_order_no = order.finance_order_no or f"FD-{order_no}"
    order.stage = "approval"
    order.business_confirm = "pending"
    order.business_confirm_reason = None
    order.sign_date = payload.sign_date
    order.sign_address = payload.sign_address
    order.property_address = payload.property_address
    order.contract_amount = contract_amount
    order.store_id = store_id
    order.store_name = store_name
    order.agent_id = agent_id
    order.agent_name = agent_name
    order.sales_id = sales_id
    order.sales_name = sales_name
    order.loan_method = payload.loan_method
    order.loan_amount = loan_amount
    order.commercial_loan_amount = commercial_amount
    order.fund_loan_amount = fund_amount
    order.loan_count = payload.loan_count
    order.customer_name = payload.customer_name
    if "customer_phone" in payload.model_fields_set:
        order.customer_phone = payload.customer_phone or None
    if "customer_id_card" in payload.model_fields_set:
        order.customer_id_card = payload.customer_id_card or None
    if "marriage" in payload.model_fields_set:
        order.marriage = payload.marriage
    if "work_type" in payload.model_fields_set:
        order.work_type = payload.work_type
    if "special_note" in payload.model_fields_set:
        order.special_note = payload.special_note or None
    if payload.multi_child is not None:
        order.multi_child = payload.multi_child
    order.bank_branch_id = branch.id
    order.bank_branch_name = branch.name
    order.bank_full_name = branch.full_name
    order.bank_short_name = bank.short_name
    order.bank_id = bank.id
    order.officer_id = officer.id
    order.officer_name = officer.name
    order.officer_phone = officer.phone
    order.follow_up_name = follow_up_name
    order.supervision = payload.supervision
    order.supervision_agency = payload.supervision_agency
    order.supervision_agency_name = payload.supervision_agency_name
    order.has_cost = payload.has_cost
    order.cost_amount = cost_amount
    order.cost_note = payload.cost_note
    order.policy_snapshot = snapshot
    order.updated_by = current.id
    order.updated_by_name = current.name

    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order.id))
    if finance is None:
        finance = FinanceOrder(
            order_id=order.id,
            order_no=order.finance_order_no,
            status="pending",
            other_cost=cost_amount,
            archive_ready=False,
            commission_locked=True,
        )
        db.add(finance)
    else:
        finance.order_no = order.finance_order_no
        finance.status = "pending"
        finance.other_cost = cost_amount
        finance.archive_ready = False
        finance.commission_locked = True
        finance.disbursed_at = None
    add_event(
        db,
        order,
        "signed",
        "签单确认",
        description=f"确认订单号 {order_no}，财务订单 {order.finance_order_no}",
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.sign_confirm",
        order,
        f"签单确认，订单号 {order_no}",
        before=before,
        after={
            **order_snapshot(order),
            "bank_branch_id": branch.id,
            "officer_id": officer.id,
            "store_id": order.store_id,
            "agent_id": order.agent_id,
            "sales_id": order.sales_id,
            "cost_amount": str(cost_amount),
        },
    )
    if perf_locked:
        current_locked_inputs = (
            order.sales_id,
            order.secondary_sales_id,
            order.secondary_sales_contribution_percent,
            order.follow_up_id,
            order.receiver_id,
            order.sign_date,
        )
        if current_locked_inputs != original_locked_inputs:
            raise AppError(
                "该订单已发生绩效结算，归属与签单日期已锁定，不能修改",
                code=40964,
                status_code=409,
            )
    from app.services.performance.writes import reconcile_performance

    reconcile_performance(
        db,
        reason=f"签单确认更新：{order.order_no}",
        current=current,
        request=request,
    )
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError("订单编号冲突，请重试", code=40931, status_code=409) from exc
    db.refresh(order)
    return serialize_order(
        db, order, sales_view=sales_view_for_response(order, current), current=current
    )
