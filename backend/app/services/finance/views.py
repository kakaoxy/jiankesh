"""财务订单响应映射：把计算结果转成 049 §5 契约模型（列表项、详情、记录、时间线）。"""

from datetime import date
from decimal import Decimal

from app.core.money_display import format_wan
from app.models.finance import FinancePayment, FinanceReceipt
from app.schemas.finance import (
    FinanceBankCard,
    FinanceOrderDetailResponse,
    FinanceOrderExcerpt,
    FinanceOrderListItem,
    FinancePayableCard,
    FinancePayableItem,
    FinanceReceivableItem,
    FinanceSettlementRecord,
    FinanceTimelineItem,
)
from app.services.finance.calc import (
    RECEIPT_CHANNEL,
    RECEIVABLE_ORDER,
    ZERO,
    ComputedOrder,
    fmt_money,
    fmt_rate,
    receipt_channel,
)

COMPANY_TAG = "公司端"
PAYMENT_ALLOCATION_TEXT = "冲减员工应付积分总额（不按政策项归集）"


def receivable_due_label(calc: ComputedOrder) -> str:
    if calc.receivable_state == "settled":
        return "应收已结清"
    if calc.receivable_state == "pending":
        return "待放款后起算"
    if calc.receivable_due_date is None:
        return "待确认到期日"
    return f"{calc.receivable_due_date:%m-%d} 到期 · {calc.receivable_note}"


def payable_due_label(calc: ComputedOrder) -> str:
    if calc.payable_state == "settled":
        return "应付已结清"
    if calc.payable_state == "pending":
        return "待放款后起算"
    if calc.payable_due_date is None:
        return "待确认到期日"
    return f"{calc.payable_due_date:%m-%d} 到期 · {calc.payable_note}"


def build_policy_text(calc: ComputedOrder) -> str:
    order = calc.order
    side_label = "对私" if order.sales_policy_side == "pri" else "对公"
    base_rate = order.sales_policy_rate if order.sales_policy_rate is not None else ZERO
    inner = f"{side_label} {fmt_rate(base_rate)}‰"
    if order.sales_stage_mode is not None and order.sales_stage_value is not None:
        inner += " + 阶段"
    if order.sales_special_mode is not None and order.sales_special_value is not None:
        inner += " + 特别"
    marked = "财务已标记垫付" if calc.finance.advance_subsidy else "财务未标记垫付"
    return f"销售政策（{inner}）+ 垫付补贴 {fmt_rate(calc.subsidy_rate)}‰（{marked}）"


def build_recalc_note(calc: ComputedOrder) -> str | None:
    if not calc.disbursed:
        return None
    rate = fmt_rate(calc.subsidy_rate)
    if calc.sign_estimate_total is not None and calc.recalc_delta is not None:
        delta = calc.recalc_delta
        if delta > 0:
            change = f"重算增加 {fmt_money(delta)} 积分"
        elif delta < 0:
            change = f"重算减少 {fmt_money(-delta)} 积分"
        else:
            change = "重算无差额"
        prefix = (
            f"签单商贷 {format_wan(calc.base_sign, unit=True)} → "
            f"放款商贷 {format_wan(calc.base, unit=True)}；"
            f"销售政策版本、所选对公/对私及阶段/特别沿用签单快照，{change}。"
        )
    else:
        prefix = f"签单预估不可计算，当前销售政策合计 {fmt_money(calc.policy_total)} 积分。"
    if calc.finance.advance_subsidy:
        suffix = (
            f"财务标记垫付后，按放款商贷额 × {rate}‰（配置项）加计 "
            f"{fmt_money(calc.advance_subsidy_amount)} 积分，合计应付 "
            f"{fmt_money(calc.payable_total)} 积分；不计入绩效内佣。"
        )
    else:
        suffix = (
            f"财务未标记垫付，不计垫付补贴；员工应付 {fmt_money(calc.payable_total)} 积分，"
            "不计入绩效内佣。"
        )
    return prefix + suffix


def build_list_item(calc: ComputedOrder) -> FinanceOrderListItem:
    return FinanceOrderListItem(
        id=calc.finance.id,
        finance_no=calc.finance.order_no,
        order_no=calc.order.order_no or "",
        client_name=calc.order.customer_name,
        bank_id=calc.bank_id,
        bank_name=calc.bank_name,
        bank_branch_id=calc.branch_id,
        institution_name=calc.institution_name,
        sales_id=calc.order.sales_id,
        sales_name=calc.order.sales_name,
        sign_date=calc.order.sign_date,
        disbursement_date=calc.d0,
        disbursed=calc.disbursed,
        status=calc.status,
        status_label=calc.status_label,
        advance_subsidy=calc.finance.advance_subsidy,
        has_cost=calc.order.has_cost,
        cost_amount=calc.order.cost_amount if calc.order.cost_amount is not None else ZERO,
        cost_note=calc.order.cost_note,
        receivable_total=calc.receivable_total,
        receivable_paid=calc.receivable_paid,
        receivable_out=calc.receivable_out,
        payable_total=calc.payable_total,
        payable_paid=calc.payable_paid,
        payable_out=calc.payable_out,
        advance_subsidy_amount=calc.advance_subsidy_amount,
        advance_subsidy_if_marked=calc.advance_subsidy_if_marked,
        advance_subsidy_base=calc.base,
        advance_subsidy_base_label=calc.base_label,
        receivable_due_date=calc.receivable_due_date,
        payable_due_date=calc.payable_due_date,
        receivable_state=calc.receivable_state,
        payable_state=calc.payable_state,
        receivable_note=calc.receivable_note,
        payable_note=calc.payable_note,
        receivable_paid_pct=calc.receivable_paid_pct,
        payable_paid_pct=calc.payable_paid_pct,
        selectable=calc.selectable,
        select_disabled_reason=calc.select_disabled_reason,
    )


def _bank_card(calc: ComputedOrder) -> FinanceBankCard:
    last = calc.receipts[0] if calc.receipts else None
    return FinanceBankCard(
        branch_name=calc.institution_name,
        bank_name=calc.bank_name,
        policy_version_no=calc.policy_version_no,
        policy_effective_from=calc.policy_effective_from,
        snapshot_missing=calc.snapshot_missing,
        base_label=calc.base_label,
        commercial_amount=calc.base,
        fund_amount=calc.fund_amount,
        total_amount=calc.total_amount,
        items=[
            FinanceReceivableItem(
                key=item.key,
                name=item.name,
                tag=COMPANY_TAG,
                formula=item.formula,
                total=item.total,
                paid=item.paid,
                outstanding=item.outstanding,
                settled=item.settled,
                settled_at=item.settled_at,
            )
            for item in calc.receivables
        ],
        receipt_count=len(calc.receipts),
        last_receipt_date=last.received_date if last is not None else None,
        last_receipt_channel=receipt_channel(last) if last is not None else None,
        last_receipt_amount=last.amount if last is not None else None,
        receivable_total=calc.receivable_total,
        receivable_paid=calc.receivable_paid,
        receivable_out=calc.receivable_out,
        paid_pct=calc.receivable_paid_pct,
        due_date=calc.receivable_due_date,
        due_state=calc.receivable_state,
        due_label=receivable_due_label(calc),
    )


def _payable_card(calc: ComputedOrder) -> FinancePayableCard:
    return FinancePayableCard(
        sale_name=calc.order.sales_name or "—",
        policy_text=build_policy_text(calc),
        subsidy_rate=calc.subsidy_rate,
        sign_base_label="签单商贷",
        sign_commercial_amount=calc.base_sign,
        current_base_label=calc.base_label,
        current_commercial_amount=calc.base,
        sign_estimate_total=calc.sign_estimate_total,
        policy_total=calc.policy_total,
        recalc_delta=calc.recalc_delta,
        subsidy_amount=calc.advance_subsidy_amount,
        subsidy_estimate=not calc.disbursed,
        items=[
            FinancePayableItem(
                key=item.key,
                name=item.name,
                formula=item.formula,
                amount=item.amount,
                included=item.included,
                tag=item.tag,
            )
            for item in calc.payable_items
        ],
        payable_total=calc.payable_total,
        payable_paid=calc.payable_paid,
        payable_out=calc.payable_out,
        paid_pct=calc.payable_paid_pct,
        due_date=calc.payable_due_date,
        due_state=calc.payable_state,
        due_label=payable_due_label(calc),
        recalc_note=build_recalc_note(calc),
    )


def _excerpt(calc: ComputedOrder) -> FinanceOrderExcerpt:
    order = calc.order
    secondary = order.secondary_sales_contribution_percent
    primary = Decimal("100") - secondary if secondary is not None else Decimal("100")
    return FinanceOrderExcerpt(
        contract_amount=order.contract_amount,
        loan_method=order.loan_method,
        loan_amount=order.loan_amount,
        commercial_loan_amount=order.commercial_loan_amount,
        fund_loan_amount=order.fund_loan_amount,
        property_address=order.property_address,
        officer_name=order.officer_name,
        follow_up_name=order.follow_up_name,
        receiver_name=order.receiver_name,
        supervision=order.supervision,
        supervision_agency_name=order.supervision_agency_name or order.supervision_agency,
        sales_name=order.sales_name,
        secondary_sales_name=order.secondary_sales_name,
        secondary_sales_contribution_percent=secondary,
        primary_contribution_percent=primary,
        contribution_locked=order.sales_contribution_locked_at is not None,
    )


def _receipt_reference(receipt: FinanceReceipt) -> str:
    mode = "批量导入" if receipt.import_batch_id is not None else "单笔登记"
    if receipt.voucher_name:
        return f"{receipt.voucher_name}（选填）· {mode}"
    return f"未上传凭证（选填）· {mode}"


def _payment_reference(payment: FinancePayment) -> str:
    if payment.voucher_name:
        return f"{payment.voucher_name}（选填）· 单笔登记"
    return "未上传附件（选填）· 单笔登记"


def build_records(calc: ComputedOrder) -> list[FinanceSettlementRecord]:
    rows: list[tuple[tuple[object, ...], FinanceSettlementRecord]] = []
    settlements_by_receipt: dict[int, list] = {}
    for row in sorted(
        calc.settlements,
        key=lambda item: (RECEIVABLE_ORDER.get(item.item_key, 99), item.id),
    ):
        settlements_by_receipt.setdefault(row.receipt_id, []).append(row)
    for receipt in calc.receipts:
        linked = settlements_by_receipt.get(receipt.id, [])
        allocation = (
            " · ".join(f"{row.item_name} {fmt_money(row.amount)} 积分" for row in linked) or "—"
        )
        record = FinanceSettlementRecord(
            key=f"receipt:{receipt.id}",
            kind="receipt",
            date=receipt.received_date,
            amount=receipt.amount,
            type_label="银行到账",
            party=calc.institution_name,
            channel=receipt_channel(receipt),
            allocation_text=allocation,
            reference_text=_receipt_reference(receipt),
            operator_name=receipt.operator_name,
            created_at=receipt.created_at,
        )
        rows.append(((receipt.received_date, receipt.created_at, receipt.id, 1), record))
    for payment in calc.payments:
        record = FinanceSettlementRecord(
            key=f"payment:{payment.id}",
            kind="payment",
            date=payment.paid_date,
            amount=payment.amount,
            type_label="员工付款",
            party=f"{calc.order.sales_name or '—'} · 员工付款",
            channel=RECEIPT_CHANNEL,
            allocation_text=PAYMENT_ALLOCATION_TEXT,
            reference_text=_payment_reference(payment),
            operator_name=payment.operator_name,
            created_at=payment.created_at,
        )
        rows.append(((payment.paid_date, payment.created_at, payment.id, 0), record))
    rows.sort(key=lambda item: item[0], reverse=True)
    return [record for _, record in rows]


def _today_note(calc: ComputedOrder) -> str:
    if not calc.disbursed:
        return "待放款登记后确认应收应付并起算提醒"
    if calc.receivable_out <= 0 and calc.payable_out <= 0:
        return "应收与应付均已结清 · 已移出提醒队列"
    candidates: list[tuple[object, int]] = []
    if (
        calc.payable_out > 0
        and calc.payable_due_date is not None
        and calc.payable_rel_days is not None
    ):
        candidates.append((calc.payable_due_date, calc.payable_rel_days))
    if (
        calc.receivable_out > 0
        and calc.receivable_due_date is not None
        and calc.receivable_rel_days is not None
    ):
        candidates.append((calc.receivable_due_date, calc.receivable_rel_days))
    if not candidates:
        due_text = "待确认到期日"
    else:
        _, days = min(candidates, key=lambda item: item[0])
        due_text = f"已有逾期 {-days} 天" if days < 0 else f"距到期还有 {days} 天"
    parts = [due_text]
    if calc.payable_out > 0:
        parts.append(f"未付 {fmt_money(calc.payable_out)} 积分")
    if calc.receivable_out > 0:
        parts.append(f"未收 {fmt_money(calc.receivable_out)} 积分")
    return " · ".join(parts)


def _original_due(due: date | None) -> str:
    return f"{due:%m-%d}" if due is not None else "—"


def build_timeline(calc: ComputedOrder) -> list[FinanceTimelineItem]:
    order = calc.order
    items: list[FinanceTimelineItem] = [
        FinanceTimelineItem(
            state="done",
            date=order.sign_date,
            title="签单确认",
            note="财务订单生成 · 签单应收/应付为预估",
        )
    ]
    if calc.disbursed:
        items.append(
            FinanceTimelineItem(
                state="done",
                date=calc.d0,
                title="放款登记",
                note=f"到期提醒起算 D0 · 按放款商贷 {format_wan(calc.base, unit=True)} 重算",
            )
        )
    else:
        items.append(
            FinanceTimelineItem(
                state="pending",
                date=None,
                title="放款登记",
                note="待放款登记后确定应收应付并起算提醒",
            )
        )
    items.append(
        FinanceTimelineItem(state="today", date=calc.today, title="今天", note=_today_note(calc))
    )
    if not calc.disbursed:
        items.append(
            FinanceTimelineItem(state="pending", date=None, title="应付到期", note="待放款后起算")
        )
        items.append(
            FinanceTimelineItem(state="pending", date=None, title="应收到期", note="待放款后起算")
        )
    else:
        if calc.payable_out <= 0:
            items.append(
                FinanceTimelineItem(
                    state="done",
                    date=calc.payable_due_date,
                    title="应付到期 · 已结清",
                    note=f"原到期 {_original_due(calc.payable_due_date)} · 员工应付已付清",
                )
            )
        else:
            items.append(
                FinanceTimelineItem(
                    state="over" if calc.payable_state == "over" else "soon",
                    date=calc.payable_due_date,
                    title="应付到期",
                    note=(
                        f"{'已标记' if calc.finance.advance_subsidy else '未标记'}垫付 · "
                        f"{calc.payable_days} 天 · 未付 {fmt_money(calc.payable_out)} 积分"
                    ),
                )
            )
        if calc.receivable_out <= 0:
            items.append(
                FinanceTimelineItem(
                    state="done",
                    date=calc.receivable_due_date,
                    title="应收到期 · 已结清",
                    note=f"原到期 {_original_due(calc.receivable_due_date)} · 应收已结清",
                )
            )
        else:
            items.append(
                FinanceTimelineItem(
                    state="over" if calc.receivable_state == "over" else "soon",
                    date=calc.receivable_due_date,
                    title="应收到期",
                    note=(
                        f"{calc.institution_name} {calc.branch_days} 天 · "
                        f"未收 {fmt_money(calc.receivable_out)} 积分"
                    ),
                )
            )
    return items


def build_detail(calc: ComputedOrder) -> FinanceOrderDetailResponse:
    base = build_list_item(calc)
    return FinanceOrderDetailResponse(
        **base.model_dump(),
        bank=_bank_card(calc),
        payable=_payable_card(calc),
        excerpt=_excerpt(calc),
        records=build_records(calc),
        timeline=build_timeline(calc),
        today=calc.today,
    )
