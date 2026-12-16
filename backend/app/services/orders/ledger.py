"""商户账本服务（032 D3/§6）：按单一账，归订单销售人本人，金额派生不落库。

公式（§6.3）：
    基础 = 商贷放款额(元) × points_rate‰ ÷ 1000，四舍五入到分；
    应付 = 基础 + 阶段 + 特别 + 调整，原始和一次舍入到分；
    已付 = 支付流水合计；未付 = 应付 − 已付。
支付流水只增不删改（D7），金额 >0、最多 2 位小数、不超过 max(未付, 0)。
"""

from collections.abc import Sequence
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import (
    MortgageOrder,
    OrderMerchantLedger,
    OrderMerchantLedgerLog,
    OrderMerchantLedgerPayment,
)
from app.schemas.merchant_ledger import (
    MerchantLedgerLogResponse,
    MerchantLedgerPaymentResponse,
    MerchantLedgerResponse,
    MerchantLedgerUpdate,
    PaymentStatus,
)
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.orders.common import order_or_404

CENT = Decimal("0.01")
POINTS_DIVISOR = Decimal("1000")
ZERO = Decimal("0")

MSG_FORBIDDEN = "无访问权限"
MSG_PAYMENT_INVALID = "支付金额必须大于 0"
MSG_PAYMENT_DECIMALS = "支付金额最多保留 2 位小数"
MSG_PAYMENT_OVER = "支付金额不能超过未付金额"
MSG_PAYMENT_FUTURE = "日期不能选以后"


def _quantize(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def commercial_base(order: MortgageOrder) -> Decimal:
    """点数基数：放款后取实际放款商贷额，未放款取当前商贷额（033 口径）。"""
    if order.stage in ("disbursed", "done") and order.disbursement_commercial_amount is not None:
        return order.disbursement_commercial_amount
    if order.commercial_loan_amount is not None:
        return order.commercial_loan_amount
    if order.loan_method == "商贷" and order.loan_amount is not None:
        return order.loan_amount
    return ZERO


def compute_payable(
    order: MortgageOrder,
    *,
    points_rate: Decimal,
    stage_enabled: bool,
    stage_amount: Decimal,
    special_enabled: bool,
    special_amount: Decimal,
    adjust_direction: str,
    adjust_amount: Decimal,
) -> tuple[Decimal, Decimal]:
    """返回（应付, 基础点数金额）；基础先到分，原始和再一次性到分（§6.3/031 口径）。"""
    base = _quantize(commercial_base(order) * points_rate / POINTS_DIVISOR)
    stage = stage_amount if stage_enabled else ZERO
    special = special_amount if special_enabled else ZERO
    direction = {"increase": Decimal("1"), "decrease": Decimal("-1"), "none": ZERO}[
        adjust_direction
    ]
    payable = _quantize(base + stage + special + adjust_amount * direction)
    return payable, base


def payment_status(paid: Decimal, payable: Decimal) -> PaymentStatus:
    """支付状态派生（§6.4）：0 未支付；未达应付为部分支付；否则已付清。"""
    if paid == ZERO:
        return "未支付"
    if paid < payable:
        return "部分支付"
    return "已付清"


def paid_amounts(db: Session, ledger_ids: Sequence[int]) -> dict[int, Decimal]:
    """批量已付合计；无支付流水的账本不出现在结果里，调用方按 0 处理（C3 单一来源）。"""
    ids = list(ledger_ids)
    if not ids:
        return {}
    rows = db.execute(
        select(
            OrderMerchantLedgerPayment.ledger_id,
            func.sum(OrderMerchantLedgerPayment.amount),
        )
        .where(OrderMerchantLedgerPayment.ledger_id.in_(ids))
        .group_by(OrderMerchantLedgerPayment.ledger_id)
    ).all()
    return {ledger_id: Decimal(str(total)) for ledger_id, total in rows}


def paid_amount(db: Session, ledger_id: int) -> Decimal:
    """单账已付合计；未记流水返回 0。"""
    return paid_amounts(db, [ledger_id]).get(ledger_id, ZERO)


def payments_by_ledger(
    db: Session, ledger_ids: Sequence[int]
) -> dict[int, list[MerchantLedgerPaymentResponse]]:
    """批量支付流水，排序与单账详情一致（支付日期 → ID）。"""
    ids = list(ledger_ids)
    if not ids:
        return {}
    grouped: dict[int, list[MerchantLedgerPaymentResponse]] = {}
    for row in db.scalars(
        select(OrderMerchantLedgerPayment)
        .where(OrderMerchantLedgerPayment.ledger_id.in_(ids))
        .order_by(OrderMerchantLedgerPayment.pay_date, OrderMerchantLedgerPayment.id)
    ):
        grouped.setdefault(row.ledger_id, []).append(
            MerchantLedgerPaymentResponse.model_validate(row)
        )
    return grouped


def logs_by_ledger(
    db: Session, ledger_ids: Sequence[int]
) -> dict[int, list[MerchantLedgerLogResponse]]:
    """批量操作记录，排序与单账详情一致（创建时间 → ID）。"""
    ids = list(ledger_ids)
    if not ids:
        return {}
    grouped: dict[int, list[MerchantLedgerLogResponse]] = {}
    for row in db.scalars(
        select(OrderMerchantLedgerLog)
        .where(OrderMerchantLedgerLog.ledger_id.in_(ids))
        .order_by(OrderMerchantLedgerLog.created_at, OrderMerchantLedgerLog.id)
    ):
        grouped.setdefault(row.ledger_id, []).append(MerchantLedgerLogResponse.model_validate(row))
    return grouped


def payable_of(order: MortgageOrder, ledger: OrderMerchantLedger) -> Decimal:
    """账本应付：政策字段 → compute_payable 的唯一入口（详情/列表/汇总共用，C3）。"""
    payable, _ = compute_payable(
        order,
        points_rate=ledger.points_rate,
        stage_enabled=ledger.stage_enabled,
        stage_amount=ledger.stage_amount,
        special_enabled=ledger.special_enabled,
        special_amount=ledger.special_amount,
        adjust_direction=ledger.adjust_direction,
        adjust_amount=ledger.adjust_amount,
    )
    return payable


def ledger_response(
    order: MortgageOrder,
    ledger: OrderMerchantLedger,
    *,
    paid: Decimal,
    payments: Sequence[MerchantLedgerPaymentResponse],
    logs: Sequence[MerchantLedgerLogResponse],
) -> MerchantLedgerResponse:
    """按单账本响应：金额派生统一走 compute_payable/payment_status（C3）。"""
    payable = payable_of(order, ledger)
    return MerchantLedgerResponse(
        order_id=order.id,
        owner_id=ledger.owner_id,
        points_rate=ledger.points_rate,
        stage_enabled=ledger.stage_enabled,
        stage_amount=ledger.stage_amount,
        special_enabled=ledger.special_enabled,
        special_amount=ledger.special_amount,
        adjust_direction=ledger.adjust_direction,
        adjust_amount=ledger.adjust_amount,
        payable=payable,
        paid=paid,
        unpaid=payable - paid,
        payment_status=payment_status(paid, payable),
        has_policy=True,
        payments=list(payments),
        logs=list(logs),
        updated_at=ledger.updated_at,
    )


def _serialize(
    db: Session, order: MortgageOrder, ledger: OrderMerchantLedger | None
) -> MerchantLedgerResponse:
    if ledger is None:
        payable, _ = compute_payable(
            order,
            points_rate=ZERO,
            stage_enabled=False,
            stage_amount=ZERO,
            special_enabled=False,
            special_amount=ZERO,
            adjust_direction="none",
            adjust_amount=ZERO,
        )
        return MerchantLedgerResponse(
            order_id=order.id,
            owner_id=None,
            points_rate=ZERO,
            stage_enabled=False,
            stage_amount=ZERO,
            special_enabled=False,
            special_amount=ZERO,
            adjust_direction="none",
            adjust_amount=ZERO,
            payable=payable,
            paid=ZERO,
            unpaid=payable,
            payment_status="未支付",
            has_policy=False,
        )
    return ledger_response(
        order,
        ledger,
        paid=paid_amount(db, ledger.id),
        payments=payments_by_ledger(db, [ledger.id]).get(ledger.id, []),
        logs=logs_by_ledger(db, [ledger.id]).get(ledger.id, []),
    )


def _ledger_of(db: Session, order_id: int) -> OrderMerchantLedger | None:
    return db.scalar(
        select(OrderMerchantLedger).where(OrderMerchantLedger.order_id == order_id).limit(1)
    )


def _ensure_owner(order: MortgageOrder, current: CurrentUser) -> None:
    """账本归订单销售人个人，其他任何人（含管理员）不可见可改。"""
    if order.sales_id != current.id:
        raise AppError(MSG_FORBIDDEN, code=40301, status_code=403)


def _normalize(payload: MerchantLedgerUpdate) -> dict[str, object]:
    return {
        "points_rate": payload.points_rate,
        "stage_enabled": payload.stage_enabled,
        "stage_amount": payload.stage_amount if payload.stage_enabled else ZERO,
        "special_enabled": payload.special_enabled,
        "special_amount": payload.special_amount if payload.special_enabled else ZERO,
        "adjust_direction": payload.adjust_direction,
        "adjust_amount": payload.adjust_amount if payload.adjust_direction != "none" else ZERO,
    }


def _policy_detail(values: dict[str, object]) -> str:
    stage = f"阶段 {values['stage_amount']} 元" if values["stage_enabled"] else "阶段 不享受"
    special = f"特别 {values['special_amount']} 元" if values["special_enabled"] else "特别 不享受"
    direction = {"increase": "增加", "decrease": "减少", "none": "不调整"}[
        str(values["adjust_direction"])
    ]
    adjust = values["adjust_amount"] if values["adjust_direction"] != "none" else 0
    return f"点数 {values['points_rate']}‰ · {stage} · {special} · 手动调整 {direction} {adjust} 元"


def _action_of(order: MortgageOrder, *, ledger_exists: bool) -> str:
    """操作日志词表：业务确认页保存 → 确认时填商户政策；首次 → 新建报单时填写。"""
    if (
        order.stage == "approval"
        and order.approval_result in ("approved", "rejected")
        and order.business_confirm == "pending"
    ):
        return "确认时填商户政策"
    return "修改商户政策" if ledger_exists else "新建报单时填写"


def _add_log(
    db: Session, ledger: OrderMerchantLedger, current: CurrentUser, action: str, detail: str
) -> None:
    db.add(
        OrderMerchantLedgerLog(
            ledger_id=ledger.id,
            actor_id=current.id,
            actor_name=current.name,
            action=action,
            detail=detail,
        )
    )


def _audit(
    db: Session,
    request: Request,
    current: CurrentUser,
    order: MortgageOrder,
    action_code: str,
    summary: str,
    *,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    record_audit(
        db,
        request,
        action_code=action_code,
        result="success",
        actor=current,
        object_type="mortgage_order",
        object_id=str(order.id),
        object_name=order.order_no or order.appointment_no,
        detail_summary=summary,
        before=before,
        after=after,
    )


def get_ledger(db: Session, current: CurrentUser, order_id: int) -> MerchantLedgerResponse:
    """读取本人订单账本；未建账返回空账本（空账本合法）。"""
    order = order_or_404(db, order_id)
    _ensure_owner(order, current)
    return _serialize(db, order, _ledger_of(db, order.id))


def upsert_ledger(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: MerchantLedgerUpdate,
    request: Request,
) -> MerchantLedgerResponse:
    """整单保存商户政策；首次/修改/业务确认填写分别记操作日志。"""
    order = order_or_404(db, order_id, for_update=True)
    _ensure_owner(order, current)
    ledger = _ledger_of(db, order.id)
    ledger_exists = ledger is not None
    values = _normalize(payload)
    before = None
    if ledger is None:
        ledger = OrderMerchantLedger(order_id=order.id, owner_id=current.id)
        db.add(ledger)
    else:
        before = {
            "points_rate": str(ledger.points_rate),
            "stage_enabled": ledger.stage_enabled,
            "stage_amount": str(ledger.stage_amount),
            "special_enabled": ledger.special_enabled,
            "special_amount": str(ledger.special_amount),
            "adjust_direction": ledger.adjust_direction,
            "adjust_amount": str(ledger.adjust_amount),
        }
    for field, value in values.items():
        setattr(ledger, field, value)
    ledger.owner_id = current.id
    db.flush()

    action = _action_of(order, ledger_exists=ledger_exists)
    detail = _policy_detail(values)
    _add_log(db, ledger, current, action, detail)
    _audit(
        db,
        request,
        current,
        order,
        "order.merchant_ledger.update",
        f"{action}：{detail}",
        before=before,
        after={key: str(value) for key, value in values.items()},
    )
    db.commit()
    db.refresh(ledger)
    return _serialize(db, order, ledger)


def _validate_payment_amount(amount: Decimal, unpaid: Decimal) -> None:
    if amount <= ZERO:
        raise AppError(
            MSG_PAYMENT_INVALID,
            code=42247,
            status_code=422,
            field_errors={"amount": MSG_PAYMENT_INVALID},
        )
    if amount != amount.quantize(CENT):
        raise AppError(
            MSG_PAYMENT_DECIMALS,
            code=42248,
            status_code=422,
            field_errors={"amount": MSG_PAYMENT_DECIMALS},
        )
    allowed = max(unpaid, ZERO)
    if amount > allowed:
        raise AppError(
            MSG_PAYMENT_OVER,
            code=42249,
            status_code=422,
            field_errors={"amount": MSG_PAYMENT_OVER},
        )


def _validate_pay_date(pay_date: date) -> None:
    """032 §5.9-3：支付日期只允许过去与当天，禁止未来（前端置灰 + 服务端同口径拦截）。"""
    if pay_date > today_shanghai():
        raise AppError(
            MSG_PAYMENT_FUTURE,
            code=42251,
            status_code=422,
            field_errors={"pay_date": MSG_PAYMENT_FUTURE},
        )


def add_payment(
    db: Session,
    current: CurrentUser,
    order_id: int,
    pay_date: date,
    amount: Decimal,
    request: Request,
) -> MerchantLedgerResponse:
    """添加支付：只增不删改，校验 >0 / 2 位小数 / 不超过 max(未付, 0)。"""
    order = order_or_404(db, order_id, for_update=True)
    _ensure_owner(order, current)
    _validate_pay_date(pay_date)
    ledger = _ledger_of(db, order.id)
    if ledger is None:
        raise AppError(
            "请先填写商户政策再添加支付",
            code=42250,
            status_code=422,
            field_errors={"amount": "请先填写商户政策再添加支付"},
        )
    payable, _ = compute_payable(
        order,
        points_rate=ledger.points_rate,
        stage_enabled=ledger.stage_enabled,
        stage_amount=ledger.stage_amount,
        special_enabled=ledger.special_enabled,
        special_amount=ledger.special_amount,
        adjust_direction=ledger.adjust_direction,
        adjust_amount=ledger.adjust_amount,
    )
    paid = paid_amount(db, ledger.id)
    unpaid = payable - paid
    _validate_payment_amount(amount, unpaid)

    payment = OrderMerchantLedgerPayment(
        ledger_id=ledger.id,
        pay_date=pay_date,
        amount=amount,
        created_by=current.id,
        created_by_name=current.name,
    )
    db.add(payment)
    db.flush()
    # 支付流水新增同样属于账本变更：刷新最近更新时间，避免列表排序/响应仍停留在上次改政策的时刻。
    ledger.updated_at = datetime.now(UTC)
    new_paid = paid + amount
    detail = (
        f"支付 {amount} 元（{pay_date.isoformat()}），"
        f"已付 {new_paid} 元 / 未付 {payable - new_paid} 元"
    )
    _add_log(db, ledger, current, "添加支付", detail)
    _audit(
        db,
        request,
        current,
        order,
        "order.merchant_ledger.payment.create",
        detail,
        after={
            "payment_id": str(payment.id),
            "pay_date": pay_date.isoformat(),
            "amount": str(amount),
        },
    )
    db.commit()
    db.refresh(ledger)
    return _serialize(db, order, ledger)
