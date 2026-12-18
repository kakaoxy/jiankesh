"""绩效佣金只读接口视图：员工月度点数、订单结算、历史、待扣、核算与回款批。"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import PerformanceRuleVersion
from app.schemas.performance import (
    PerformanceEmployeeOption,
    PerformanceFilterOption,
    PerformanceKpis,
    PerformanceOverviewResponse,
    PerformancePendingResponse,
    PerformancePendingRow,
    PerformancePointRow,
    PerformanceRuleHighlights,
    PerformanceScope,
    PerformanceTabBadges,
)
from app.services.performance.core import (
    CODE_INPUT_INVALID,
    ROLE_LABELS,
    ROLE_ORDER,
    Derived,
    Entry,
    OrderResult,
    current_batch_cards,
    fmt_wan,
    from_cents,
    load_derived,
    month_label,
    to_cents,
)


def money(cents: int) -> Decimal:
    return from_cents(cents)


def _bad_input(message: str, field: str = "selected_keys") -> AppError:
    return AppError(
        message, code=CODE_INPUT_INVALID, status_code=422, field_errors={field: message}
    )


def _employee_options(data: Derived) -> list[PerformanceEmployeeOption]:
    return [
        PerformanceEmployeeOption(value=str(pid), label=name, roles=roles)
        for pid, name, roles in sorted(data.employee_options(), key=lambda row: (row[1], row[0]))
    ]


def _month_options(data: Derived) -> list[PerformanceFilterOption]:
    return [PerformanceFilterOption(value=m, label=month_label(m)) for m in data.months]


def _batch_options(data: Derived) -> list[PerformanceFilterOption]:
    cards = current_batch_cards(data)
    return [
        PerformanceFilterOption(
            value=c["batch_key"],
            label=f"{c['batch_no']} · {c['batch_date_label']}",
        )
        for c in cards
    ]


def _validate_employee(employee_id: int | None, options: list[PerformanceEmployeeOption]) -> None:
    if employee_id is not None and str(employee_id) not in {o.value for o in options}:
        raise _bad_input("员工筛选不在可选范围", "employee_id")


def _validate_month(month: str | None, data: Derived) -> None:
    if month is not None and month not in data.months:
        raise _bad_input("签单月筛选不合法", "month")


def _has_rule_for_latest(data: Derived) -> PerformanceRuleVersion | None:
    if not data.rules:
        return None
    if not data.months:
        return data.rules[-1]
    from app.services.performance.core import _applicable_rule, month_start

    return _applicable_rule(data.rules, month_start(data.months[-1]))


def get_overview(db: Session, employee_id: int | None = None) -> PerformanceOverviewResponse:
    data = load_derived(db)
    employees = _employee_options(data)
    _validate_employee(employee_id, employees)
    months = _month_options(data)

    pending_entries = [e for e in data.entries if e.pending_cents > 0 and not e.ghost]
    pending_orders = {e.order_id for e in pending_entries}
    settled_entries = [
        e
        for e in data.entries
        if e.original_settled_cents != 0 or e.adjustment_cents != 0 or e.recognized_cents != 0
    ]
    batch_count = len({r.batch_key for r in data.order_results if r.batch_key})
    paid_cents = sum(to_cents(p.paid_amount) for p in data.payouts)
    settle_count = sum(1 for b in data.batches if b.kind == "settle")
    debt_cents = sum(data.accounts.values())
    adjust_count = sum(1 for e in data.entries if e.adjustment_cents != 0)
    unreceived_count = sum(
        1 for r in data.order_results if r.order.stage != "cancelled" and not r.public_settled
    )
    kpis = PerformanceKpis(
        pending_amount=money(sum(e.pending_cents for e in pending_entries)),
        pending_order_count=len(pending_orders),
        pending_entry_count=len(pending_entries),
        paid_amount=money(paid_cents),
        settle_count=settle_count,
        debt_amount=money(debt_cents),
        adjust_count=adjust_count,
        unreceived_order_count=unreceived_count,
    )

    rows: list[PerformancePointRow] = []
    for info in data.sales_infos:
        es = [
            e
            for e in data.entries
            if e.month == info.month and e.person_id == info.person_id and e.role == "sales"
        ]
        pending = [e for e in es if e.pending_cents > 0 and not e.ghost]
        settled = [e for e in es if e.original_settled_cents != 0 or e.recognized_cents != 0]
        order_count = len({e.order_id for e in es if not e.ghost and e.target_cents > 0})
        orig_sum = sum(e.original_settled_cents for e in es)
        adj_sum = sum(e.adjustment_cents for e in es)
        old_rates: list[str] = []
        for e in es:
            if e.point_changed and e.original_rate_label and e.original_rate_label not in old_rates:
                old_rates.append(e.original_rate_label)
        point_note = (
            f"原{' / '.join(old_rates)} → {info.point_label} · 回调"
            if old_rates
            else info.point_note
        )
        rows.append(
            PerformancePointRow(
                person_id=info.person_id,
                person_name=info.person_name,
                month=info.month,
                month_label=month_label(info.month),
                base_amount=money(info.base_cents),
                tier_rate=info.tier_rate,
                point_label=info.point_label,
                point_note=point_note,
                original_rates=old_rates,
                order_count=order_count,
                pending_order_count=len({e.order_id for e in pending}),
                pending_amount=money(sum(e.pending_cents for e in pending)),
                settled_order_count=len({e.order_id for e in settled}),
                original_settled_amount=money(orig_sum),
                adjustment_amount=money(adj_sum),
                has_adjustment=adj_sum != 0,
            )
        )
    if employee_id is not None:
        rows = [row for row in rows if row.person_id == employee_id]

    latest_rule = _has_rule_for_latest(data)
    highlights = (
        PerformanceRuleHighlights(
            follower_threshold_amount=latest_rule.follower_threshold_amount,
            follower_fixed_amount=latest_rule.follower_fixed_amount,
            follower_over_rate=latest_rule.follower_over_rate,
            receptionist_amount=latest_rule.receptionist_amount,
            manager_rate=latest_rule.manager_rate,
        )
        if latest_rule is not None
        else None
    )
    return PerformanceOverviewResponse(
        scope=PerformanceScope(
            min_month=data.months[0] if data.months else None,
            max_month=data.months[-1] if data.months else None,
            receipt_batch_count=batch_count,
        ),
        tab_badges=PerformanceTabBadges(
            pending_orders=len(pending_orders),
            settled_entries=len(settled_entries),
            batches=batch_count,
        ),
        kpis=kpis,
        employee_options=employees,
        month_options=months,
        rows=rows,
        rule_highlights=highlights,
        selected_employee=employee_id,
    )


def _point_sub(entry: Entry) -> str:
    if entry.role == "sales":
        return (
            f"个人月签单 {fmt_wan(entry.base_allocated_cents or 0)} → {entry.rate_label} · 全额跳档"
        )
    if entry.role == "manager":
        return (
            f"全公司月签单 {fmt_wan(entry.base_company_cents or 0)} × "
            f"{entry.rate_label.replace('（全公司）', '')}"
        )
    if entry.role == "follower":
        return "按单规则 · 查看核算明细"
    return "按单定额 · 登记了接待人"


def get_pending(
    db: Session,
    *,
    employee_id: int | None = None,
    month: str | None = None,
    batch_key: str | None = None,
) -> PerformancePendingResponse:
    data = load_derived(db)
    employees = _employee_options(data)
    _validate_employee(employee_id, employees)
    _validate_month(month, data)
    batches = _batch_options(data)
    if batch_key is not None and batch_key not in {b.value for b in batches}:
        raise _bad_input("回款批次筛选不合法", "batch_key")

    filtered: list[tuple[Entry, OrderResult]] = []
    for e in data.entries:
        if e.pending_cents <= 0 or e.ghost:
            continue
        result = data.order_results_by_id.get(e.order_id)
        if result is None:
            continue
        if employee_id is not None and e.person_id != employee_id:
            continue
        if month is not None and e.month != month:
            continue
        if batch_key is not None and result.batch_key != batch_key:
            continue
        filtered.append((e, result))
    filtered.sort(
        key=lambda pair: (
            ROLE_ORDER.get(pair[0].role, 9),
            pair[0].person_id,
            pair[0].month,
            pair[1].order.sign_date or date.min,
            pair[1].order.id,
        )
    )
    rows: list[PerformancePendingRow] = []
    for e, result in filtered:
        order = result.order
        rows.append(
            PerformancePendingRow(
                key=e.key,
                order_id=e.order_id,
                order_no=order.order_no or str(order.id),
                sign_date=order.sign_date or date.min,
                person_id=e.person_id,
                person_name=e.person_name,
                role=e.role,  # type: ignore[arg-type]
                role_label=ROLE_LABELS.get(e.role, e.role),
                month=e.month,
                month_label=month_label(e.month),
                rate_label=e.rate_label,
                point_text=e.rate_label,
                point_sub=_point_sub(e),
                note=e.note,
                sign_amount=money(result.sign_cents),
                pending_amount=money(e.pending_cents),
                batch_key=result.batch_key,
                batch_no=result.batch_no,
                batch_date=result.batch_date,
                bank_label=result.bank_label,
            )
        )
    return PerformancePendingResponse(
        rows=rows,
        row_count=len(rows),
        order_count=len({r.order_id for r in rows}),
        employees=employees,
        months=_month_options(data),
        batches=batches,
    )
