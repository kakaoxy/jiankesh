"""银行结算 / 员工结算汇总（049 §4.5–4.6、§5.9–5.10）：全部由 calc 结果聚合。"""

from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.schemas.finance import (
    FinanceBankReceipt,
    FinanceBankSettlementGroup,
    FinanceBankSettlementOrder,
    FinanceBankSettlementsResponse,
    FinanceBankSettlementStats,
    FinanceEmployeePayment,
    FinanceEmployeeSettlementGroup,
    FinanceEmployeeSettlementOrder,
    FinanceEmployeeSettlementsResponse,
    FinanceEmployeeSettlementStats,
)
from app.services.finance.calc import (
    RECEIPT_CHANNEL,
    UNREGISTERED_EMPLOYEE,
    ZERO,
    ComputedOrder,
    pct,
    q2,
    receipt_channel,
)
from app.services.finance.common import load_all_computed

_BANK_STATE_ORDER = {"over": 0, "soon": 1, "later": 2, "settled": 3, "pending": 4}
_FAR_FUTURE = date.max


def _md(value: date | None) -> str:
    return f"{value:%m-%d}" if value is not None else "—"


def _earliest(items: list[tuple[date | None, str]]) -> tuple[date | None, str]:
    available = [(due, note) for due, note in items if due is not None]
    if not available:
        return None, ""
    return min(available, key=lambda item: item[0])


# ---------- 银行结算 ----------


def _bank_group_key(calc: ComputedOrder) -> tuple[str, object]:
    if calc.branch_id is not None:
        return ("b", calc.branch_id)
    return ("n", calc.institution_name)


def _bank_due_main(overdue_count: int, soon_count: int) -> str:
    if overdue_count > 0:
        return f"逾期 {overdue_count} 笔"
    if soon_count > 0:
        return f"即将到期 {soon_count} 笔"
    return "无逾期"


def _bank_due_sub(
    *,
    overdue: list[ComputedOrder],
    soon: list[ComputedOrder],
    pending_count: int,
    disbursed: list[ComputedOrder],
) -> str:
    if overdue:
        due, _ = _earliest([(calc.receivable_due_date, calc.receivable_note) for calc in overdue])
        return f"最早到期 {_md(due)}"
    if soon:
        due, note = _earliest([(calc.receivable_due_date, calc.receivable_note) for calc in soon])
        return f"最早到期 {_md(due)}（{note}）"
    if pending_count > 0:
        return f"另有 {pending_count} 张待放款"
    unsettled = [calc for calc in disbursed if calc.receivable_out > 0]
    if unsettled:
        due, _ = _earliest([(calc.receivable_due_date, calc.receivable_note) for calc in unsettled])
        if due is None:
            return "待确认到期日"
        return f"最近到期 {_md(due)}"
    return "已全部到账"


def _bank_group_order_key(calc: ComputedOrder) -> tuple[int, bool, date, int]:
    return (
        _BANK_STATE_ORDER.get(calc.receivable_state, 9),
        calc.receivable_due_date is None,
        calc.receivable_due_date or _FAR_FUTURE,
        -calc.finance.id,
    )


def list_bank_settlements(db: Session) -> FinanceBankSettlementsResponse:
    # 银行结算需要逐笔回款行，但不使用应付分项展示明细。
    _, calcs = load_all_computed(db, build_payable_items=False)
    grouped: dict[tuple[str, object], list[ComputedOrder]] = {}
    for calc in calcs:
        grouped.setdefault(_bank_group_key(calc), []).append(calc)
    groups: list[FinanceBankSettlementGroup] = []
    for members in grouped.values():
        latest = max(members, key=lambda calc: calc.finance.id)
        disbursed = [calc for calc in members if calc.disbursed]
        pending = [calc for calc in members if not calc.disbursed]
        receivable_total = q2(sum((calc.receivable_total for calc in disbursed), ZERO))
        receivable_paid = q2(sum((calc.receivable_paid for calc in disbursed), ZERO))
        receivable_out = q2(sum((calc.receivable_out for calc in disbursed), ZERO))
        pending_receivable_total = q2(sum((calc.receivable_total for calc in pending), ZERO))
        overdue = [calc for calc in disbursed if calc.receivable_state == "over"]
        soon = [calc for calc in disbursed if calc.receivable_state == "soon"]
        receipt_rows: list[FinanceBankReceipt] = []
        for calc in disbursed:
            for receipt in calc.receipts:
                receipt_rows.append(
                    FinanceBankReceipt(
                        id=receipt.id,
                        receipt_no=receipt.receipt_no,
                        date=receipt.received_date,
                        amount=receipt.amount,
                        finance_order_id=calc.finance.id,
                        finance_no=calc.finance.order_no,
                        client_name=calc.order.customer_name,
                        channel=receipt_channel(receipt),
                        operator_name=receipt.operator_name,
                    )
                )
        receipt_rows.sort(key=lambda row: (row.date, row.id), reverse=True)
        order_rows = [
            FinanceBankSettlementOrder(
                finance_order_id=calc.finance.id,
                finance_no=calc.finance.order_no,
                order_no=calc.order.order_no or "",
                client_name=calc.order.customer_name,
                sign_date=calc.order.sign_date,
                disbursement_date=calc.d0,
                receivable_total=calc.receivable_total,
                receivable_paid=calc.receivable_paid,
                receivable_out=calc.receivable_out,
                state=calc.receivable_state,
                note=calc.receivable_note,
                due_date=calc.receivable_due_date,
            )
            for calc in sorted(disbursed, key=_bank_group_order_key)
        ]
        overdue_count, soon_count = len(overdue), len(soon)
        if overdue_count > 0:
            due_state = "over"
        elif soon_count > 0:
            due_state = "soon"
        else:
            due_state = "none"
        groups.append(
            FinanceBankSettlementGroup(
                branch_id=latest.branch_id,
                institution_name=latest.institution_name,
                bank_id=latest.bank_id,
                bank_name=latest.bank_name,
                disbursed_order_count=len(disbursed),
                pending_order_count=len(pending),
                receivable_total=receivable_total,
                receivable_paid=receivable_paid,
                receivable_out=receivable_out,
                receipt_count=len(receipt_rows),
                receipts=receipt_rows,
                orders=order_rows,
                pending_receivable_total=pending_receivable_total,
                overdue_count=overdue_count,
                soon_count=soon_count,
                due_state=due_state,
                due_main=_bank_due_main(overdue_count, soon_count),
                due_sub=_bank_due_sub(
                    overdue=overdue,
                    soon=soon,
                    pending_count=len(pending),
                    disbursed=disbursed,
                ),
            )
        )
    groups.sort(
        key=lambda group: (
            -group.receivable_out,
            group.institution_name,
            group.branch_id if group.branch_id is not None else -1,
        )
    )
    receivable_total = q2(sum((group.receivable_total for group in groups), ZERO))
    receivable_paid = q2(sum((group.receivable_paid for group in groups), ZERO))
    receivable_out = q2(sum((group.receivable_out for group in groups), ZERO))
    stats = FinanceBankSettlementStats(
        receivable_total=receivable_total,
        receivable_paid=receivable_paid,
        receivable_out=receivable_out,
        institution_count=len(groups),
        disbursed_order_count=sum(group.disbursed_order_count for group in groups),
        paid_pct=pct(receivable_paid, receivable_total),
        receipt_count=sum(group.receipt_count for group in groups),
        pending_count=sum(group.pending_order_count for group in groups),
        institutions_with_out=sum(1 for group in groups if group.receivable_out > 0),
        overdue_institution_count=sum(1 for group in groups if group.due_state == "over"),
        pending_receivable_total=q2(
            sum((group.pending_receivable_total for group in groups), ZERO)
        ),
    )
    return FinanceBankSettlementsResponse(stats=stats, groups=groups)


# ---------- 员工结算 ----------


def _employee_due_main(overdue_count: int, soon_count: int) -> str:
    if overdue_count > 0:
        return f"逾期 {overdue_count} 笔"
    if soon_count > 0:
        return f"即将到期 {soon_count} 笔"
    return "无逾期"


def _employee_due_sub(
    *,
    overdue: list[ComputedOrder],
    soon: list[ComputedOrder],
    pending_count: int,
    payable_out: Decimal,
    disbursed: list[ComputedOrder],
) -> str:
    if overdue:
        if soon:
            _, note = _earliest([(calc.payable_due_date, calc.payable_note) for calc in soon])
            return f"另有 {len(soon)} 笔 · {note}"
        due, _ = _earliest([(calc.payable_due_date, calc.payable_note) for calc in overdue])
        return f"最早到期 {_md(due)}"
    if soon:
        _, note = _earliest([(calc.payable_due_date, calc.payable_note) for calc in soon])
        return f"最早 {note}"
    if pending_count > 0:
        return f"另有 {pending_count} 张待放款"
    if payable_out == 0:
        return "无逾期"
    unpaid = [calc for calc in disbursed if calc.payable_out > 0]
    due, _ = _earliest([(calc.payable_due_date, calc.payable_note) for calc in unpaid])
    if due is None:
        return "待确认到期日"
    return f"最近到期 {_md(due)}"


def _employee_group_order_key(calc: ComputedOrder) -> tuple[int, bool, date, int]:
    return (
        0 if calc.payable_out > 0 else 1,
        calc.payable_due_date is None,
        calc.payable_due_date or _FAR_FUTURE,
        -calc.finance.id,
    )


def list_employee_settlements(db: Session) -> FinanceEmployeeSettlementsResponse:
    # 员工结算只使用付款行与应付汇总，不读取回款行与应付分项。
    _, calcs = load_all_computed(db, include_receipts=False, build_payable_items=False)
    grouped: dict[str, list[ComputedOrder]] = {}
    for calc in calcs:
        grouped.setdefault(calc.employee_key, []).append(calc)
    groups: list[FinanceEmployeeSettlementGroup] = []
    for key, members in grouped.items():
        ordered = sorted(members, key=lambda calc: calc.finance.id, reverse=True)
        latest = ordered[0]
        employee_name = next(
            (calc.order.sales_name for calc in ordered if calc.order.sales_name),
            UNREGISTERED_EMPLOYEE,
        )
        initial = employee_name[0] if employee_name else "—"
        disbursed = [calc for calc in members if calc.disbursed]
        pending = [calc for calc in members if not calc.disbursed]
        payable_total = q2(sum((calc.payable_total for calc in disbursed), ZERO))
        payable_paid = q2(sum((calc.payable_paid for calc in disbursed), ZERO))
        payable_out = q2(sum((calc.payable_out for calc in disbursed), ZERO))
        pending_payable_total = q2(sum((calc.payable_total for calc in pending), ZERO))
        overdue = [calc for calc in disbursed if calc.payable_state == "over"]
        soon = [calc for calc in disbursed if calc.payable_state == "soon"]
        payment_rows: list[FinanceEmployeePayment] = []
        for calc in disbursed:
            for payment in calc.payments:
                payment_rows.append(
                    FinanceEmployeePayment(
                        id=payment.id,
                        payment_no=payment.payment_no,
                        date=payment.paid_date,
                        amount=payment.amount,
                        finance_order_id=calc.finance.id,
                        finance_no=calc.finance.order_no,
                        channel=RECEIPT_CHANNEL,
                        operator_name=payment.operator_name,
                    )
                )
        payment_rows.sort(key=lambda row: (row.date, row.id), reverse=True)
        order_rows = [
            FinanceEmployeeSettlementOrder(
                finance_order_id=calc.finance.id,
                finance_no=calc.finance.order_no,
                order_no=calc.order.order_no or "",
                client_name=calc.order.customer_name,
                institution_name=calc.institution_name,
                sign_date=calc.order.sign_date,
                disbursement_date=calc.d0,
                payable_total=calc.payable_total,
                payable_paid=calc.payable_paid,
                payable_out=calc.payable_out,
                advance_subsidy=calc.finance.advance_subsidy,
                advance_subsidy_amount=calc.advance_subsidy_amount,
                state=calc.payable_state,
                note=calc.payable_note,
                due_date=calc.payable_due_date,
            )
            for calc in sorted(disbursed, key=_employee_group_order_key)
        ]
        overdue_count, soon_count = len(overdue), len(soon)
        if overdue_count > 0:
            due_state = "over"
        elif soon_count > 0:
            due_state = "soon"
        else:
            due_state = "none"
        groups.append(
            FinanceEmployeeSettlementGroup(
                employee_key=key,
                employee_id=latest.employee_id,
                employee_name=employee_name,
                initial=initial,
                disbursed_order_count=len(disbursed),
                pending_order_count=len(pending),
                payable_total=payable_total,
                payable_paid=payable_paid,
                payable_out=payable_out,
                payment_count=len(payment_rows),
                payments=payment_rows,
                orders=order_rows,
                pending_payable_total=pending_payable_total,
                overdue_count=overdue_count,
                soon_count=soon_count,
                due_state=due_state,
                due_main=_employee_due_main(overdue_count, soon_count),
                due_sub=_employee_due_sub(
                    overdue=overdue,
                    soon=soon,
                    pending_count=len(pending),
                    payable_out=payable_out,
                    disbursed=disbursed,
                ),
            )
        )
    groups.sort(
        key=lambda group: (
            -group.payable_out,
            group.employee_name,
            group.employee_key,
        )
    )
    disbursed_all = [calc for calc in calcs if calc.disbursed]
    overdue_orders = [calc for calc in disbursed_all if calc.payable_state == "over"]
    payable_total = q2(sum((calc.payable_total for calc in disbursed_all), ZERO))
    payable_paid = q2(sum((calc.payable_paid for calc in disbursed_all), ZERO))
    payable_out = q2(sum((calc.payable_out for calc in disbursed_all), ZERO))
    overdue_due, _ = _earliest(
        [(calc.payable_due_date, calc.payable_note) for calc in overdue_orders]
    )
    stats = FinanceEmployeeSettlementStats(
        payable_total=payable_total,
        payable_paid=payable_paid,
        payable_out=payable_out,
        overdue_amount=q2(sum((calc.payable_out for calc in overdue_orders), ZERO)),
        employee_count=len(groups),
        disbursed_order_count=len(disbursed_all),
        paid_pct=pct(payable_paid, payable_total),
        payment_count=sum(group.payment_count for group in groups),
        employees_with_out=sum(1 for group in groups if group.payable_out > 0),
        unpaid_order_count=sum(1 for calc in disbursed_all if calc.payable_out > 0),
        overdue_employee_count=sum(1 for group in groups if group.due_state == "over"),
        overdue_order_count=len(overdue_orders),
        overdue_earliest_due=overdue_due,
    )
    return FinanceEmployeeSettlementsResponse(stats=stats, groups=groups)
