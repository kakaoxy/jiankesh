"""商户账本列表服务（032 §5.8）：仅本人为销售人的订单账本，按账本更新时间倒序。

替代小程序「先拉全部订单再逐单读账本」的 N+1：一页账本的支付流水/操作记录/已付合计
全部批量读取；summary 恒为全量口径（不受分页影响）。金额与支付状态派生复用
`ledger.py` 的唯一入口 `payable_of`/`payment_status`/`paid_amounts`（C3），不在此另立口径。
"""

from collections.abc import Sequence
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import mask_name
from app.models import MortgageOrder, OrderMerchantLedger
from app.schemas.merchant_ledger import (
    MerchantLedgerListItem,
    MerchantLedgerListResponse,
    MerchantLedgerLogResponse,
    MerchantLedgerPaymentResponse,
    MerchantLedgerSummary,
)
from app.services.auth import CurrentUser
from app.services.orders.ledger import (
    ZERO,
    ledger_response,
    logs_by_ledger,
    paid_amounts,
    payable_of,
    payment_status,
    payments_by_ledger,
)

PAID_STATUS = "已付清"
PARTIAL_STATUS = "部分支付"
UNPAID_STATUS = "未支付"


def _owner_rows(
    db: Session, current: CurrentUser
) -> list[tuple[MortgageOrder, OrderMerchantLedger]]:
    """本人为销售人的订单账本（无账本单不出现）；管理员也只取本人销售的单。"""
    rows = db.execute(
        select(MortgageOrder, OrderMerchantLedger)
        .join(OrderMerchantLedger, OrderMerchantLedger.order_id == MortgageOrder.id)
        .where(MortgageOrder.sales_id == current.id)
        .order_by(OrderMerchantLedger.updated_at.desc(), OrderMerchantLedger.id.desc())
    ).all()
    return [(order, ledger) for order, ledger in rows]


def _summary(
    rows: Sequence[tuple[MortgageOrder, OrderMerchantLedger]], paid: dict[int, Decimal]
) -> MerchantLedgerSummary:
    """全量汇总：应付/已付/未付合计 + 支付状态计数，逐单口径与列表项一致。"""
    payable_total = ZERO
    paid_total = ZERO
    counts = {PAID_STATUS: 0, PARTIAL_STATUS: 0, UNPAID_STATUS: 0}
    for order, ledger in rows:
        payable = payable_of(order, ledger)
        ledger_paid = paid.get(ledger.id, ZERO)
        payable_total += payable
        paid_total += ledger_paid
        counts[payment_status(ledger_paid, payable)] += 1
    return MerchantLedgerSummary(
        payable=payable_total,
        paid=paid_total,
        unpaid=payable_total - paid_total,
        count=len(rows),
        paid_count=counts[PAID_STATUS],
        partial_count=counts[PARTIAL_STATUS],
        unpaid_count=counts[UNPAID_STATUS],
    )


def _item(
    order: MortgageOrder,
    ledger: OrderMerchantLedger,
    *,
    paid: Decimal,
    payments: Sequence[MerchantLedgerPaymentResponse],
    logs: Sequence[MerchantLedgerLogResponse],
) -> MerchantLedgerListItem:
    """列表项：订单展示字段 + 内嵌账本；客户姓名按销售视图脱敏（032 §4.5）。"""
    return MerchantLedgerListItem(
        order_id=order.id,
        order_no=order.order_no,
        customer_name=mask_name(order.customer_name) if order.customer_name else None,
        store_name=order.store_name,
        bank_short_name=order.bank_short_name,
        loan_method=order.loan_method,
        commercial_loan_amount=order.commercial_loan_amount,
        stage=order.stage,
        approval_result=order.approval_result,
        business_confirm=order.business_confirm,
        approval_date=order.approval_date,
        disbursement_date=order.disbursement_date,
        updated_at=ledger.updated_at,
        ledger=ledger_response(order, ledger, paid=paid, payments=payments, logs=logs),
    )


def list_merchant_ledgers(
    db: Session, current: CurrentUser, page: int, page_size: int
) -> MerchantLedgerListResponse:
    """分页返回本人账本；summary 覆盖全部账本，不随分页变化。"""
    rows = _owner_rows(db, current)
    paid = paid_amounts(db, [ledger.id for _, ledger in rows])
    start = (page - 1) * page_size
    page_rows = rows[start : start + page_size]
    ledger_ids = [ledger.id for _, ledger in page_rows]
    payments = payments_by_ledger(db, ledger_ids)
    logs = logs_by_ledger(db, ledger_ids)
    return MerchantLedgerListResponse(
        items=[
            _item(
                order,
                ledger,
                paid=paid.get(ledger.id, ZERO),
                payments=payments.get(ledger.id, []),
                logs=logs.get(ledger.id, []),
            )
            for order, ledger in page_rows
        ],
        total=len(rows),
        page=page,
        page_size=page_size,
        summary=_summary(rows, paid),
    )
