"""订单写服务：创建、派单、签单确认、审批、业务确认、放款、取消、完结。

状态机：dispatch → sign → approval → disbursed → done，旁路 cancelled；
转换合法性统一由 lifecycle.assert_action 判定。
每个写操作自行提交事务，并统一写时间线与审计。
"""

from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import uuid4

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import Bank, FinanceOrder, MortgageOrder
from app.schemas.order import (
    OrderApproval,
    OrderBusinessConfirm,
    OrderCancelRequest,
    OrderCreate,
    OrderDisbursement,
    OrderDispatch,
    OrderResponse,
    OrderSignConfirm,
)
from app.services.auth import CurrentUser
from app.services.banks.common import SHANGHAI, today_shanghai
from app.services.orders.common import (
    _decimal_text,
    add_event,
    can_view_full,
    order_or_404,
    order_snapshot,
    record_order_audit,
    resolve_agent,
    resolve_branch_officer,
    resolve_policy_snapshot,
    resolve_sales,
    resolve_store,
    resolve_user_name,
    serialize_order,
)
from app.services.orders.lifecycle import OrderAction, assert_action
from app.services.orders.order_no import next_order_no, validate_manual_order_no
from app.services.orders.sales_policy import (
    apply_sales_policy,
    compute_sales_policy_amount,
    resolve_sales_policy,
)


def resolve_loan_split(
    loan_method: str | None,
    loan_amount: Decimal | None,
    commercial_amount: Decimal | None,
    fund_amount: Decimal | None,
    *,
    require_combo_split: bool,
) -> tuple[Decimal | None, Decimal | None, Decimal | None]:
    """贷款拆分：返回（总额、商贷、公积金）。

    组合贷沿用原有必填校验；纯商贷/纯公积金未传拆分时按贷款方式用总额补全，
    保证报单/签单/审批/放款全链路拆分口径一致。金额为空时不生成 0/0 拆分。
    """
    if loan_method in ("商贷", "公积金"):
        # 030：纯贷金额选填，显式 0 与未传等价（前端清空金额时会提交 0.00），
        # 否则纯公积金留空会被下方 total<=0 误判为「贷款金额必须大于 0」。
        if commercial_amount == 0:
            commercial_amount = None
        if fund_amount == 0:
            fund_amount = None
        # 纯贷未填金额且未传拆分时保持“金额选填”的旧行为，不把空金额写成 0/0。
        if (
            commercial_amount is None
            and fund_amount is None
            and (loan_amount is None or loan_amount <= 0)
        ):
            return loan_amount, None, None
        is_commercial = loan_method == "商贷"
        if is_commercial and fund_amount is not None and fund_amount > 0:
            raise AppError(
                "纯商贷公积金金额必须为 0",
                code=42234,
                status_code=422,
                field_errors={"fund_loan_amount": "纯商贷公积金金额必须为 0"},
            )
        if not is_commercial and commercial_amount is not None and commercial_amount > 0:
            raise AppError(
                "纯公积金商贷金额必须为 0",
                code=42234,
                status_code=422,
                field_errors={"commercial_loan_amount": "纯公积金商贷金额必须为 0"},
            )
        if is_commercial:
            commercial = commercial_amount if commercial_amount is not None else loan_amount
            fund = Decimal("0")
            total = commercial
        else:
            commercial = Decimal("0")
            fund = fund_amount if fund_amount is not None else loan_amount
            total = fund
        if total is None:
            return loan_amount, None, None
        if total <= 0:
            raise AppError(
                "贷款金额必须大于 0",
                code=42234,
                status_code=422,
                field_errors={"loan_amount": "贷款金额必须大于 0"},
            )
        return total, commercial, fund

    if commercial_amount is None and fund_amount is None:
        if require_combo_split and loan_method == "组合贷":
            raise AppError(
                "组合贷需分别填写商贷和公积金金额",
                code=42234,
                status_code=422,
                field_errors={
                    "commercial_loan_amount": "组合贷需填写商贷金额",
                    "fund_loan_amount": "组合贷需填写公积金金额",
                },
            )
        return loan_amount, None, None
    if loan_method is None:
        raise AppError(
            "请选择贷款方式",
            code=42234,
            status_code=422,
            field_errors={"loan_method": "填写拆分金额前请选择贷款方式"},
        )
    commercial = commercial_amount or Decimal("0")
    fund = fund_amount or Decimal("0")
    if loan_method == "组合贷" and (commercial <= 0 or fund <= 0):
        raise AppError(
            "组合贷商贷和公积金金额均须大于 0",
            code=42234,
            status_code=422,
            field_errors={
                "commercial_loan_amount": "组合贷商贷金额须大于 0",
                "fund_loan_amount": "组合贷公积金金额须大于 0",
            },
        )
    total = commercial + fund
    if total <= 0:
        raise AppError(
            "贷款金额必须大于 0",
            code=42234,
            status_code=422,
            field_errors={"loan_amount": "贷款金额必须大于 0"},
        )
    return total, commercial, fund


def _local_date(value: datetime) -> date:
    """订单时间戳转上海业务日，与 today_shanghai() 的判定口径保持一致。"""
    return value.astimezone(SHANGHAI).date()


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
        bank = db.get(Bank, payload.intention_bank_id)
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
    db.commit()
    db.refresh(order)
    # 复用已校验的经纪人对象，避免 serialize_order 再次按主键查询。
    return serialize_order(
        db, order, agents={agent.id: agent} if agent is not None else {}, current=current
    )


def dispatch_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderDispatch,
    request: Request,
) -> OrderResponse:
    """派单：机构/信贷员/跟单人/接待人/监管写入，状态推进到待签单。"""
    order = order_or_404(db, order_id, for_update=True)
    assert_action(db, order, OrderAction.DISPATCH)
    branch, bank, officer = resolve_branch_officer(db, payload.bank_branch_id, payload.officer_id)
    follow_up_id, follow_up_name = resolve_user_name(
        db, payload.follow_up_id, "跟单人", "follow_up_id"
    )
    receiver_name = order.receiver_name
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
    return serialize_order(db, order, current=current)


def sign_confirm_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderSignConfirm,
    request: Request,
) -> OrderResponse:
    """签单确认：校验日期/政策，生成编号与政策快照，同一事务创建财务订单。"""
    order = order_or_404(db, order_id, for_update=True)
    assert_action(db, order, OrderAction.SIGN_CONFIRM)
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
        sales_pub_subsidy = sales_stage_applied = sales_special_applied = False
    else:
        policy_base_amount = (
            commercial_amount
            if payload.loan_method == "组合贷" and commercial_amount is not None
            else loan_amount
        )
        sales_pub_subsidy = payload.sales_pub_subsidy
        sales_stage_applied = payload.sales_stage_applied
        sales_special_applied = payload.sales_special_applied
    selection = resolve_sales_policy(
        db,
        branch_id=branch.id,
        policy_date=payload.sign_date,
        loan_amount=policy_base_amount,
        side=payload.sales_policy_side,
        pub_subsidy=sales_pub_subsidy,
        stage_applied=sales_stage_applied,
        special_applied=sales_special_applied,
    )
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
    # 门店/经纪人/销售人可在签单确认修正，归属变更必须进审计，故单独并入快照。
    before = {
        **order_snapshot(order),
        "store_id": order.store_id,
        "agent_id": order.agent_id,
        "sales_id": order.sales_id,
    }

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
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError("订单编号冲突，请重试", code=40931, status_code=409) from exc
    db.refresh(order)
    return serialize_order(db, order, current=current)


def register_approval(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderApproval,
    request: Request,
) -> OrderResponse:
    """登记审批结果；审批通过后等待销售业务确认。"""
    order = order_or_404(db, order_id, for_update=True)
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
    return serialize_order(db, order, current=current)


def business_confirm_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderBusinessConfirm,
    request: Request,
) -> OrderResponse:
    """销售确认/驳回：审批通过单确认解锁归档与佣金；未通过单确认仍锁定；驳回保持锁定。"""
    order = order_or_404(db, order_id, for_update=True)
    if order.sales_id != current.id and "order.case.update" not in current.permissions:
        raise AppError("仅报单销售本人可进行业务确认", code=40301, status_code=403)
    assert_action(db, order, OrderAction.BUSINESS_CONFIRM)
    if order.approval_result == "pending":
        raise AppError("审批未登记，不能进行业务确认", code=40930, status_code=409)
    if payload.result == "confirmed" and order.business_confirm == "confirmed":
        raise AppError("业务确认已确认，请勿重复提交", code=40930, status_code=409)
    if payload.result == "rejected" and order.business_confirm != "pending":
        raise AppError("仅待确认订单可驳回", code=40930, status_code=409)
    if payload.result == "pending" and order.business_confirm != "rejected":
        raise AppError("仅已驳回订单可撤销驳回", code=40930, status_code=409)
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order.id))
    if finance is None:
        raise AppError("财务订单不存在，请检查签单确认", code=40930, status_code=409)

    # 028：业务确认补充/确认对接经纪人。确认时必须有效；驳回/撤销驳回不强制。
    agent_id = order.agent_id
    agent_name = order.agent_name
    if payload.agent_id is not None:
        agent = resolve_agent(db, payload.agent_id, order.store_id)
        assert agent is not None
        agent_id, agent_name = agent.id, agent.name
    elif payload.result == "confirmed":
        if agent_id is None:
            raise AppError(
                "业务确认前请补充对接经纪人",
                code=42230,
                status_code=422,
                field_errors={"agent_id": "对接经纪人必填"},
            )
        # 未重新选择也要确认现有经纪人仍启用且属于本门店，避免历史停用档案被带过。
        agent = resolve_agent(db, agent_id, order.store_id)
        assert agent is not None
        agent_name = agent.name
    agent_changed = agent_id != order.agent_id or agent_name != order.agent_name

    before = {
        **order_snapshot(order),
        "agent_id": order.agent_id,
        "agent_name": order.agent_name,
        "archive_ready": finance.archive_ready,
        "commission_locked": finance.commission_locked,
    }
    order.agent_id = agent_id
    order.agent_name = agent_name
    order.business_confirm = payload.result
    order.business_confirm_reason = payload.reason
    if payload.result == "pending":
        order.business_confirmed_by = None
        order.business_confirmed_by_name = None
        order.business_confirmed_at = None
    else:
        order.business_confirmed_by = current.id
        order.business_confirmed_by_name = current.name
        order.business_confirmed_at = datetime.now(UTC)
    if payload.result == "confirmed":
        # 033 Q1：仅审批通过单确认才解锁归档与佣金；未通过单无放款/应收，确认后仍锁定。
        approved = order.approval_result == "approved"
        finance.archive_ready = approved
        finance.commission_locked = not approved
        title = "销售确认"
    elif payload.result == "rejected":
        finance.archive_ready = False
        finance.commission_locked = True
        title = "销售驳回"
    else:
        finance.archive_ready = False
        finance.commission_locked = True
        title = "销售撤销驳回"
    order.updated_by = current.id
    order.updated_by_name = current.name

    description = payload.reason
    if agent_changed:
        agent_note = f"对接经纪人：{agent_name or '未指定'}"
        description = f"{description}；{agent_note}" if description else agent_note

    add_event(
        db,
        order,
        "business_confirm",
        title,
        description=description,
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.business_confirm",
        order,
        title,
        before=before,
        after={
            **order_snapshot(order),
            "agent_id": order.agent_id,
            "agent_name": order.agent_name,
            "archive_ready": finance.archive_ready,
            "commission_locked": finance.commission_locked,
        },
    )
    db.commit()
    db.refresh(order)
    return serialize_order(db, order, current=current)


def register_disbursement(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderDisbursement,
    request: Request,
) -> OrderResponse:
    """放款登记：金额允许与审批金额不一致（须勾选已核对），并按放款商贷额重算返佣。"""
    order = order_or_404(db, order_id, for_update=True)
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
        order.sales_policy_amount = compute_sales_policy_amount(
            policy_base,
            policy_rate,
            pub_subsidy_rate=order.sales_pub_subsidy_rate,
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
    return serialize_order(db, order, current=current)


def cancel_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderCancelRequest,
    request: Request,
) -> OrderResponse:
    """取消订单：仅待签单/已派单可取消；审批通过后不允许再取消。"""
    order = order_or_404(db, order_id, for_update=True)
    if not can_view_full(current) and order.sales_id != current.id:
        raise AppError("无访问权限", code=40301, status_code=403)
    assert_action(db, order, OrderAction.CANCEL)
    if order.approval_result == "approved":
        raise AppError("审批已通过，不能取消订单", code=40930, status_code=409)

    before = order_snapshot(order)
    order.stage = "cancelled"
    order.cancelled_at = datetime.now(UTC)
    order.cancel_reason = payload.reason
    order.updated_by = current.id
    order.updated_by_name = current.name

    add_event(db, order, "cancelled", "取消订单", description=payload.reason, actor=current)
    record_order_audit(
        db,
        request,
        current,
        "order.cancel",
        order,
        f"取消订单：{payload.reason}",
        before=before,
        after=order_snapshot(order),
    )
    db.commit()
    db.refresh(order)
    return serialize_order(db, order, current=current)


def complete_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    request: Request,
) -> OrderResponse:
    """完结订单：必须已放款且业务确认通过。"""
    order = order_or_404(db, order_id, for_update=True)
    assert_action(db, order, OrderAction.COMPLETE)
    if order.business_confirm != "confirmed":
        raise AppError("业务未确认，不能完结订单", code=40930, status_code=409)

    before = order_snapshot(order)
    order.stage = "done"
    order.completed_at = datetime.now(UTC)
    order.updated_by = current.id
    order.updated_by_name = current.name

    add_event(db, order, "completed", "订单完结", actor=current)
    record_order_audit(
        db,
        request,
        current,
        "order.complete",
        order,
        "订单完结",
        before=before,
        after=order_snapshot(order),
    )
    db.commit()
    db.refresh(order)
    return serialize_order(db, order, current=current)
