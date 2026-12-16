"""报单：创建预约单。"""

from decimal import Decimal
from uuid import uuid4

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import Bank, MortgageOrder
from app.schemas.order import OrderCreate, OrderResponse
from app.services.auth import CurrentUser
from app.services.orders.commands.loan_split import resolve_loan_split
from app.services.orders.common import (
    add_event,
    is_valid_db_id,
    order_snapshot,
    record_order_audit,
    resolve_agent,
    resolve_sales,
    resolve_store,
    resolve_user_name,
    sales_view_for_response,
    serialize_order,
)
from app.services.wechat.notify import enqueue_order_created


def create_order(
    db: Session, current: CurrentUser, payload: OrderCreate, request: Request
) -> OrderResponse:
    """新建预约单；销售人默认登录人，可指定其他有报单权限的员工。"""
    sales_id, sales_name = resolve_sales(db, current, payload.sales_id)
    store_id, store_name = resolve_store(
        db, payload.store_id, payload.store_name, sales_id=sales_id
    )
    agent = resolve_agent(db, payload.agent_id, store_id)
    agent_id = agent.id if agent is not None else None
    agent_name = agent.name if agent is not None else (payload.agent_name or "未分配经纪人")
    follow_up_name = None
    if payload.follow_up_id is not None:
        _, follow_up_name = resolve_user_name(db, payload.follow_up_id, "跟单人", "follow_up_id")
    receiver_name = None
    if payload.receiver_id is not None:
        _, receiver_name = resolve_user_name(db, payload.receiver_id, "接待人", "receiver_id")

    intention_bank_name = payload.intention_bank_name
    intention_bank_short = payload.intention_bank_short
    if payload.intention_bank_id is not None:
        bank = (
            db.get(Bank, payload.intention_bank_id)
            if is_valid_db_id(payload.intention_bank_id)
            else None
        )
        if bank is None:
            raise AppError("意向银行不存在", code=40423, status_code=404)
        intention_bank_name = bank.name
        intention_bank_short = bank.short_name

    # 030：报单必须选择贷款方式；商贷/组合贷的商贷金额必填，纯公积金商贷为 0。
    # 组合贷的商贷/公积金两项由 resolve_loan_split 统一要求，避免直连 API 绕过前端校验。
    if payload.loan_method is None:
        raise AppError(
            "请选择贷款方式",
            code=42234,
            status_code=422,
            field_errors={"loan_method": "请选择贷款方式"},
        )
    if payload.loan_method == "商贷" and (
        payload.commercial_loan_amount is None or payload.commercial_loan_amount <= 0
    ):
        raise AppError(
            "商贷金额必须大于 0",
            code=42234,
            status_code=422,
            field_errors={"commercial_loan_amount": "商贷金额必须大于 0"},
        )
    loan_amount, commercial_amount, fund_amount = resolve_loan_split(
        payload.loan_method,
        payload.loan_amount,
        payload.commercial_loan_amount,
        payload.fund_loan_amount,
        require_combo_split=True,
    )
    if (
        payload.contract_amount is not None
        and loan_amount is not None
        and payload.contract_amount > 0
        and loan_amount > payload.contract_amount
    ):
        raise AppError(
            "按揭金额不能大于合同价",
            code=42234,
            status_code=422,
            field_errors={"loan_amount": "按揭金额不能大于合同价"},
        )
    order = MortgageOrder(
        # 先写唯一临时值，flush 拿到自增 id 后再改成 A-{1000+id}，避免并发创建撞唯一约束。
        appointment_no=f"P-{uuid4().hex[:12]}",
        stage="dispatch",
        business_confirm="pending",
        appointment_date=payload.appointment_date,
        appointment_time=payload.appointment_time,
        appointment_address=payload.appointment_address,
        customer_name=payload.customer_name,
        customer_phone=payload.customer_phone,
        customer_id_card=payload.customer_id_card,
        marriage=payload.marriage,
        work_type=payload.work_type,
        special_note=payload.special_note,
        store_id=store_id,
        store_name=store_name,
        agent_id=agent_id,
        agent_name=agent_name,
        sales_id=sales_id,
        sales_name=sales_name,
        follow_up_id=payload.follow_up_id,
        follow_up_name=follow_up_name,
        receiver_id=payload.receiver_id,
        receiver_name=receiver_name,
        contract_amount=payload.contract_amount,
        loan_method=payload.loan_method,
        loan_amount=loan_amount,
        commercial_loan_amount=commercial_amount,
        fund_loan_amount=fund_amount,
        loan_count=payload.loan_count,
        multi_child=payload.multi_child,
        intention_bank_id=payload.intention_bank_id,
        intention_bank_name=intention_bank_name,
        intention_bank_short=intention_bank_short,
        merchant_policy=payload.merchant_policy,
        supervision=payload.supervision,
        supervision_agency=payload.supervision_agency,
        supervision_agency_name=payload.supervision_agency_name,
        has_cost=False,
        cost_amount=Decimal("0"),
        created_by=current.id,
        created_by_name=current.name,
        updated_by=current.id,
        updated_by_name=current.name,
    )
    db.add(order)
    db.flush()
    order.appointment_no = f"A-{1000 + order.id}"
    add_event(
        db,
        order,
        "created",
        "创建预约单",
        description=f"预约日期 {payload.appointment_date.isoformat()}",
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.create",
        order,
        f"创建预约单 {order.appointment_no}",
        after=order_snapshot(order),
    )
    # 042：跟单提醒与报单同事务入队（只写记录不外发）；开关关闭时为空操作。
    enqueue_order_created(db, order)
    db.commit()
    db.refresh(order)
    # 复用已校验的经纪人对象，避免 serialize_order 再次按主键查询。
    return serialize_order(
        db,
        order,
        agents={agent.id: agent} if agent is not None else {},
        sales_view=sales_view_for_response(order, current),
        current=current,
    )
