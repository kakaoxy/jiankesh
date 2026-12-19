"""财务工作台（058 §3.3）：只统计所选签单月已放款财务订单，复用财务 calc 真源。"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import WorkbenchReporterGroup, WorkbenchReporterGroupMember
from app.schemas.workbench import (
    WorkbenchBankReceivable,
    WorkbenchCompanyAdvanceDetail,
    WorkbenchCompanyAdvanceGroup,
    WorkbenchCompanyAdvanceSummary,
    WorkbenchEmployeePayable,
    WorkbenchFinanceResponse,
    WorkbenchFinanceSummary,
    WorkbenchMonthlyAdvanceItem,
    WorkbenchPayableSummary,
    WorkbenchReceivableSummary,
)
from app.services.banks.common import today_shanghai
from app.services.finance.calc import ComputedOrder
from app.services.finance.common import load_all_computed
from app.services.finance.settlements import _bank_group_key
from app.services.workbench.common import (
    ZERO,
    paid_pct_decimal,
    q2,
    resolve_month,
    six_month_spans,
)

UNGROUPED_NAME = "未分组"


def _company_advance_amount(calc: ComputedOrder) -> Decimal:
    """D4：已放款且银行应收未结清时，已结算给员工的 payable_paid 全额计入公司垫款。"""
    if calc.disbursed and calc.receivable_out > 0 and calc.payable_paid > 0:
        return q2(calc.payable_paid)
    return ZERO


@dataclass
class _EmployeeAccumulator:
    employee_key: str
    employee_id: int | None
    name: str
    total: Decimal = ZERO
    paid: Decimal = ZERO
    outstanding: Decimal = ZERO
    advance_subsidy: Decimal = ZERO
    advance_order_count: int = 0


@dataclass
class _AdvanceGroupAccumulator:
    group_id: int | None
    group_name: str
    amount: Decimal = ZERO
    order_count: int = 0
    employee_keys: set[str] = field(default_factory=set)


def _load_groups(
    db: Session,
) -> tuple[
    list[WorkbenchReporterGroup],
    dict[int, WorkbenchReporterGroup],
    dict[int, int],
]:
    groups = list(
        db.scalars(
            select(WorkbenchReporterGroup).order_by(
                WorkbenchReporterGroup.sort_order, WorkbenchReporterGroup.id
            )
        )
    )
    group_map = {group.id: group for group in groups}
    membership: dict[int, int] = {}
    for member in db.scalars(select(WorkbenchReporterGroupMember)):
        if member.group_id in group_map:
            membership[member.user_id] = member.group_id
    return groups, group_map, membership


def get_finance(db: Session, month: str | None) -> WorkbenchFinanceResponse:
    today = today_shanghai()
    window = resolve_month(month, today=today)
    groups, group_map, membership = _load_groups(db)
    group_rank = {group.id: index for index, group in enumerate(groups)}

    _, calcs = load_all_computed(db, today=today, include_receipts=False, build_payable_items=False)
    month_calcs: list[ComputedOrder] = [
        calc
        for calc in calcs
        if calc.disbursed
        and calc.order.sign_date is not None
        and window.start <= calc.order.sign_date <= window.as_of
    ]

    receivable_total = q2(sum((calc.receivable_total for calc in month_calcs), ZERO))
    receivable_paid = q2(sum((calc.receivable_paid for calc in month_calcs), ZERO))
    receivable_out = q2(sum((calc.receivable_out for calc in month_calcs), ZERO))
    payable_total = q2(sum((calc.payable_total for calc in month_calcs), ZERO))
    payable_paid = q2(sum((calc.payable_paid for calc in month_calcs), ZERO))
    payable_out = q2(sum((calc.payable_out for calc in month_calcs), ZERO))
    advance_subsidy_included = q2(sum((calc.advance_subsidy_amount for calc in month_calcs), ZERO))

    # ---------- 公司垫款（D4）----------
    advance_calcs = [calc for calc in month_calcs if _company_advance_amount(calc) > 0]
    company_amount = q2(sum((_company_advance_amount(calc) for calc in advance_calcs), ZERO))
    company_people_count = len({calc.employee_key for calc in advance_calcs})
    company_order_count = len(advance_calcs)

    advance_group_accs: dict[int | None, _AdvanceGroupAccumulator] = {}
    for calc in advance_calcs:
        group_id = membership.get(calc.employee_id) if calc.employee_id is not None else None
        if group_id is not None and group_id not in group_map:
            group_id = None
        acc = advance_group_accs.get(group_id)
        if acc is None:
            acc = _AdvanceGroupAccumulator(
                group_id=group_id,
                group_name=group_map[group_id].name if group_id is not None else UNGROUPED_NAME,
            )
            advance_group_accs[group_id] = acc
        acc.amount += _company_advance_amount(calc)
        acc.order_count += 1
        acc.employee_keys.add(calc.employee_key)

    advance_groups: list[WorkbenchCompanyAdvanceGroup] = []
    for group in groups:
        acc = advance_group_accs.get(group.id)
        if acc is None or acc.amount <= 0:
            continue
        advance_groups.append(
            WorkbenchCompanyAdvanceGroup(
                group_id=group.id,
                group_name=group.name,
                order_count=acc.order_count,
                people_count=len(acc.employee_keys),
                amount=q2(acc.amount),
            )
        )
    ungrouped_acc = advance_group_accs.get(None)
    if ungrouped_acc is not None and ungrouped_acc.amount > 0:
        advance_groups.append(
            WorkbenchCompanyAdvanceGroup(
                group_id=None,
                group_name=UNGROUPED_NAME,
                order_count=ungrouped_acc.order_count,
                people_count=len(ungrouped_acc.employee_keys),
                amount=q2(ungrouped_acc.amount),
            )
        )

    # ---------- 近 6 个月公司垫款趋势（D5）----------
    spans = six_month_spans(window.year, window.month_num)
    trend_counts = {span.key: 0 for span in spans}
    trend_amounts = {span.key: ZERO for span in spans}
    for calc in calcs:
        if not calc.disbursed or calc.order.sign_date is None:
            continue
        if calc.order.sign_date > window.as_of:
            continue
        key = calc.order.sign_date.strftime("%Y-%m")
        if key not in trend_counts:
            continue
        amount = _company_advance_amount(calc)
        if amount > 0:
            trend_counts[key] += 1
            trend_amounts[key] += amount
    monthly_advances = [
        WorkbenchMonthlyAdvanceItem(
            month=span.key,
            order_count=trend_counts[span.key],
            amount=q2(trend_amounts[span.key]),
        )
        for span in spans
    ]

    # ---------- 对银行应收（按机构）----------
    bank_groups: dict[tuple[str, object], list[ComputedOrder]] = {}
    for calc in month_calcs:
        bank_groups.setdefault(_bank_group_key(calc), []).append(calc)
    bank_receivables: list[WorkbenchBankReceivable] = []
    for members in bank_groups.values():
        representative = max(members, key=lambda item: item.finance.id)
        total = q2(sum((calc.receivable_total for calc in members), ZERO))
        paid = q2(sum((calc.receivable_paid for calc in members), ZERO))
        outstanding = q2(sum((calc.receivable_out for calc in members), ZERO))
        bank_receivables.append(
            WorkbenchBankReceivable(
                branch_id=representative.branch_id,
                bank_name=representative.bank_name,
                institution_name=representative.institution_name,
                total=total,
                paid=paid,
                outstanding=outstanding,
                paid_pct=paid_pct_decimal(paid, total),
            )
        )
    bank_receivables.sort(key=lambda item: (-item.outstanding, -item.total, item.institution_name))

    # ---------- 对员工应付（按个人）----------
    employee_accs: dict[str, _EmployeeAccumulator] = {}
    for calc in month_calcs:
        acc = employee_accs.get(calc.employee_key)
        if acc is None:
            acc = _EmployeeAccumulator(
                employee_key=calc.employee_key,
                employee_id=calc.employee_id,
                name=calc.employee_name,
            )
            employee_accs[calc.employee_key] = acc
        acc.total += calc.payable_total
        acc.paid += calc.payable_paid
        acc.outstanding += calc.payable_out
        acc.advance_subsidy += calc.advance_subsidy_amount
        if calc.finance.advance_subsidy:
            acc.advance_order_count += 1

    employee_items: list[WorkbenchEmployeePayable] = []
    for acc in employee_accs.values():
        group_id = membership.get(acc.employee_id) if acc.employee_id is not None else None
        if group_id is not None and group_id not in group_map:
            group_id = None
        group_name = group_map[group_id].name if group_id is not None else UNGROUPED_NAME
        total = q2(acc.total)
        outstanding = q2(acc.outstanding)
        advance_subsidy = q2(acc.advance_subsidy)
        employee_items.append(
            WorkbenchEmployeePayable(
                employee_id=acc.employee_id,
                name=acc.name,
                group_id=group_id,
                group_name=group_name,
                total=total,
                paid=q2(acc.paid),
                outstanding=outstanding,
                advance_subsidy=advance_subsidy,
                advance_order_count=acc.advance_order_count,
                has_unpaid=outstanding > 0,
                has_advance_subsidy=advance_subsidy > 0,
            )
        )

    def _employee_sort_key(item: WorkbenchEmployeePayable) -> tuple[Any, ...]:
        rank = group_rank.get(item.group_id) if item.group_id is not None else None
        return (
            0 if rank is not None else 1,
            rank if rank is not None else 0,
            -item.total,
            item.name,
            1 if item.employee_id is None else 0,
            item.employee_id or 0,
        )

    employee_items.sort(key=_employee_sort_key)

    return WorkbenchFinanceResponse(
        month=window.month,
        is_current_month=window.is_current_month,
        summary=WorkbenchFinanceSummary(
            receivable=WorkbenchReceivableSummary(
                total=receivable_total,
                paid=receivable_paid,
                outstanding=receivable_out,
                paid_pct=paid_pct_decimal(receivable_paid, receivable_total),
            ),
            payable=WorkbenchPayableSummary(
                total=payable_total,
                paid=payable_paid,
                outstanding=payable_out,
                paid_pct=paid_pct_decimal(payable_paid, payable_total),
                advance_subsidy_included=advance_subsidy_included,
            ),
            company_advance=WorkbenchCompanyAdvanceSummary(
                amount=company_amount,
                order_count=company_order_count,
                people_count=company_people_count,
            ),
        ),
        monthly_advances=monthly_advances,
        company_advance=WorkbenchCompanyAdvanceDetail(
            amount=company_amount,
            order_count=company_order_count,
            people_count=company_people_count,
            groups=advance_groups,
        ),
        bank_receivables=bank_receivables,
        employee_payables=employee_items,
    )
