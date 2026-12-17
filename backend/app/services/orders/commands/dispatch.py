"""派单：机构/信贷员/跟单人写入，推进到待签单。"""

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.schemas.order import OrderDispatch, OrderResponse
from app.services.auth import CurrentUser
from app.services.orders.commands.loan_split import resolve_loan_split
from app.services.orders.common import (
    add_event,
    ensure_order_writable,
    order_or_404,
    order_snapshot,
    record_order_audit,
    resolve_branch_officer,
    resolve_sales,
    resolve_user_name,
    sales_view_for_response,
    serialize_order,
)
from app.services.orders.lifecycle import OrderAction, assert_action


def dispatch_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderDispatch,
    request: Request,
) -> OrderResponse:
    """派单：机构/信贷员/跟单人/接待人/监管写入，状态推进到待签单。"""
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    assert_action(db, order, OrderAction.DISPATCH)
    branch, bank, officer = resolve_branch_officer(db, payload.bank_branch_id, payload.officer_id)
    follow_up_id, follow_up_name = resolve_user_name(
        db, payload.follow_up_id, "跟单人", "follow_up_id"
    )
    # 接待人随本次派单目标态保存：清空（null/未传）时姓名同步清空，避免 id=null 残留旧姓名。
    receiver_name: str | None = None
    if payload.receiver_id is not None:
        _, receiver_name = resolve_user_name(db, payload.receiver_id, "接待人", "receiver_id")

    appointment_date = payload.appointment_date or order.appointment_date
    appointment_time = payload.appointment_time or order.appointment_time
    appointment_address = (
        payload.appointment_address.strip()
        if payload.appointment_address is not None
        else order.appointment_address
    )
    sales_id, sales_name = order.sales_id, order.sales_name
    if payload.sales_id is not None and payload.sales_id != order.sales_id:
        sales_id, sales_name = resolve_sales(db, current, payload.sales_id)

    missing: list[tuple[str, str]] = []
    if appointment_date is None:
        missing.append(("appointment_date", "预约签单日期"))
    if appointment_time is None:
        missing.append(("appointment_time", "预约签单时间"))
    if not appointment_address or len(appointment_address.strip()) < 2:
        missing.append(("appointment_address", "签单地址"))
    if sales_id is None:
        missing.append(("sales_id", "销售人"))
    if missing:
        raise AppError(
            f"派单前请补全：{'、'.join(label for _, label in missing)}",
            code=42230,
            status_code=422,
            field_errors={key: f"{label}必填" for key, label in missing},
        )

    before = {
        **order_snapshot(order),
        "bank_branch_id": order.bank_branch_id,
        "officer_id": order.officer_id,
        "follow_up_id": order.follow_up_id,
        "appointment_date": order.appointment_date.isoformat() if order.appointment_date else None,
        "appointment_time": order.appointment_time.isoformat() if order.appointment_time else None,
        "appointment_address": order.appointment_address,
        "sales_id": order.sales_id,
    }
    # 派单页可修正贷款方式与商贷/公积金金额：留空沿用订单现值，修改后重算总额并写审计。
    method_changed = payload.loan_method is not None and payload.loan_method != order.loan_method
    next_loan_method = payload.loan_method if payload.loan_method is not None else order.loan_method
    # 方式变更且未显式提交拆分时，不沿用旧拆分（组合贷的公积金对纯商贷会冲突）；
    # 交给 resolve_loan_split 用订单总额补全，既保留总额，也避免误报 422。
    commercial_input = (
        payload.commercial_loan_amount
        if "commercial_loan_amount" in payload.model_fields_set
        else (None if method_changed else order.commercial_loan_amount)
    )
    fund_input = (
        payload.fund_loan_amount
        if "fund_loan_amount" in payload.model_fields_set
        else (None if method_changed else order.fund_loan_amount)
    )
    if next_loan_method is None and (commercial_input is not None or fund_input is not None):
        raise AppError(
            "请选择贷款方式",
            code=42234,
            status_code=422,
            field_errors={"loan_method": "请选择贷款方式后再填写拆分金额"},
        )
    loan_amount = order.loan_amount
    commercial_amount = order.commercial_loan_amount
    fund_amount = order.fund_loan_amount
    # 两项都留空且贷款方式未变时视为沿用现值，不能把组合贷已存在的拆分清空。
    split_edit = method_changed or commercial_input is not None or fund_input is not None
    if next_loan_method is not None and split_edit:
        loan_amount, commercial_amount, fund_amount = resolve_loan_split(
            next_loan_method,
            order.loan_amount,
            commercial_input,
            fund_input,
            require_combo_split=False,
        )
    order.loan_method = next_loan_method
    order.bank_branch_id = branch.id
    order.bank_branch_name = branch.name
    order.bank_full_name = branch.full_name
    order.bank_short_name = bank.short_name
    order.bank_id = bank.id
    order.officer_id = officer.id
    order.officer_name = officer.name
    order.officer_phone = officer.phone
    order.follow_up_id = follow_up_id
    order.follow_up_name = follow_up_name
    order.receiver_id = payload.receiver_id
    order.receiver_name = receiver_name
    if payload.supervision is not None:
        order.supervision = payload.supervision
        order.supervision_agency = payload.supervision_agency
        order.supervision_agency_name = payload.supervision_agency_name
    order.appointment_date = appointment_date
    order.appointment_time = appointment_time
    order.appointment_address = appointment_address
    order.sales_id = sales_id
    order.sales_name = sales_name
    order.loan_amount = loan_amount
    order.commercial_loan_amount = commercial_amount
    order.fund_loan_amount = fund_amount
    order.stage = "sign"
    order.updated_by = current.id
    order.updated_by_name = current.name

    add_event(
        db,
        order,
        "dispatched",
        "派单",
        description=f"分配至 {bank.short_name}·{branch.name}，信贷员 {officer.name}",
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.dispatch",
        order,
        f"派单至 {bank.short_name}·{branch.name}",
        before=before,
        after={
            **order_snapshot(order),
            "bank_branch_id": order.bank_branch_id,
            "officer_id": order.officer_id,
            "follow_up_id": order.follow_up_id,
            "appointment_date": order.appointment_date.isoformat()
            if order.appointment_date
            else None,
            "appointment_time": order.appointment_time.isoformat()
            if order.appointment_time
            else None,
            "appointment_address": order.appointment_address,
            "sales_id": order.sales_id,
        },
    )
    db.commit()
    db.refresh(order)
    return serialize_order(
        db, order, sales_view=sales_view_for_response(order, current), current=current
    )
