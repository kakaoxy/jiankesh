"""财务订单总览、可批量处理 ID 与详情查询（049 §5.1–5.3）。"""

from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from app.schemas.finance import (
    FinanceAdvanceFilter,
    FinanceBankOption,
    FinanceCostFilter,
    FinanceOrderDetailResponse,
    FinanceOrderListResponse,
    FinanceOrderStats,
    FinanceOrderTab,
    FinanceOrderTabItem,
    FinanceRiskFilter,
    FinanceSelectableIdsResponse,
)
from app.services.finance.calc import (
    TAB_ORDER,
    ZERO,
    AlertStats,
    ComputedOrder,
    pct,
)
from app.services.finance.calc import alert_stats_for as _alert_stats_for
from app.services.finance.common import (
    load_all_computed,
    load_one_computed,
)
from app.services.finance.views import build_detail, build_list_item


@dataclass
class FinanceOrderFilters:
    """总览/可批量处理 ID/导出的共用过滤条件。"""

    tab: FinanceOrderTab = "all"
    q: str | None = None
    bank_id: int | None = None
    risk: FinanceRiskFilter = "all"
    cost: FinanceCostFilter = "all"
    advance: FinanceAdvanceFilter = "all"

    def clean_q(self) -> str | None:
        if self.q is None:
            return None
        trimmed = self.q.strip()
        return trimmed or None


def matches_filter(calc: ComputedOrder, filters: FinanceOrderFilters) -> bool:
    if filters.tab != "all" and calc.status != filters.tab:
        return False
    if filters.bank_id is not None and calc.bank_id != filters.bank_id:
        return False
    has_over = calc.receivable_state == "over" or calc.payable_state == "over"
    has_soon = calc.receivable_state == "soon" or calc.payable_state == "soon"
    if filters.risk == "over" and not has_over:
        return False
    if filters.risk == "soon" and not has_soon:
        return False
    if filters.risk == "clear" and (has_over or has_soon):
        return False
    if filters.cost == "has" and not calc.order.has_cost:
        return False
    if filters.cost == "none" and calc.order.has_cost:
        return False
    if filters.advance == "marked" and not calc.finance.advance_subsidy:
        return False
    if filters.advance == "unmarked" and calc.finance.advance_subsidy:
        return False
    needle = filters.clean_q()
    if needle is not None:
        lowered = needle.lower()
        haystacks = (
            calc.finance.order_no,
            calc.order.order_no,
            calc.order.customer_name,
            calc.institution_name,
            calc.bank_name,
            calc.order.sales_name,
        )
        if not any(lowered in (value or "").lower() for value in haystacks if value is not None):
            return False
    return True


def filter_calcs(calcs: list[ComputedOrder], filters: FinanceOrderFilters) -> list[ComputedOrder]:
    """按总览过滤条件筛选；calcs 已按默认排序（finance_orders.id DESC）。"""
    return [calc for calc in calcs if matches_filter(calc, filters)]


def _build_stats(calcs: list[ComputedOrder]) -> tuple[FinanceOrderStats, AlertStats]:
    disbursed = [calc for calc in calcs if calc.disbursed]
    pending = [calc for calc in calcs if not calc.disbursed]
    bank_total = sum((calc.receivable_total for calc in disbursed), ZERO)
    bank_paid = sum((calc.receivable_paid for calc in disbursed), ZERO)
    bank_out = sum((calc.receivable_out for calc in disbursed), ZERO)
    pay_total = sum((calc.payable_total for calc in disbursed), ZERO)
    pay_paid = sum((calc.payable_paid for calc in disbursed), ZERO)
    pay_out = sum((calc.payable_out for calc in disbursed), ZERO)
    alerts = _alert_stats_for(calcs)
    stats = FinanceOrderStats(
        bank_total=bank_total,
        bank_paid=bank_paid,
        bank_out=bank_out,
        bank_paid_pct=pct(bank_paid, bank_total),
        pay_total=pay_total,
        pay_paid=pay_paid,
        pay_out=pay_out,
        pay_paid_pct=pct(pay_paid, pay_total),
        reminder_count=alerts.reminder_count,
        overdue_count=alerts.overdue_count,
        soon_count=alerts.soon_count,
        oldest_overdue_days=alerts.oldest_overdue_days,
        pending_count=len(pending),
        pending_receivable_total=sum((calc.receivable_total for calc in pending), ZERO),
    )
    return stats, alerts


def _tab_counts(calcs: list[ComputedOrder]) -> list[FinanceOrderTabItem]:
    counts: dict[str, int] = {key: 0 for key, _ in TAB_ORDER}
    counts["all"] = len(calcs)
    for calc in calcs:
        counts[calc.status] = counts.get(calc.status, 0) + 1
    return [
        FinanceOrderTabItem(key=key, label=label, count=counts.get(key, 0))
        for key, label in TAB_ORDER
    ]


def _bank_options(calcs: list[ComputedOrder]) -> list[FinanceBankOption]:
    names: dict[int, str] = {}
    for calc in calcs:
        if calc.bank_id is not None and calc.bank_name and calc.bank_id not in names:
            names[calc.bank_id] = calc.bank_name
    return [
        FinanceBankOption(bank_id=bank_id, bank_name=name)
        for bank_id, name in sorted(names.items(), key=lambda item: (item[1], item[0]))
    ]


def list_orders(
    db: Session,
    filters: FinanceOrderFilters,
    *,
    page: int,
    page_size: int,
    today: date | None = None,
) -> FinanceOrderListResponse:
    # 列表响应不包含应付分项/回款明细：跳过展示用分项组装与回款行读取，统计口径不变。
    data, calcs = load_all_computed(
        db, today=today, include_receipts=False, build_payable_items=False
    )
    stats, _ = _build_stats(calcs)
    filtered = filter_calcs(calcs, filters)
    start = (page - 1) * page_size
    page_calcs = filtered[start : start + page_size]
    return FinanceOrderListResponse(
        items=[build_list_item(calc) for calc in page_calcs],
        total=len(filtered),
        page=page,
        page_size=page_size,
        total_orders=len(calcs),
        tabs=_tab_counts(calcs),
        stats=stats,
        bank_options=_bank_options(calcs),
        advance_rate=data.config().advance_subsidy_rate,
        today=data.today,
    )


def selectable_ids(
    db: Session,
    filters: FinanceOrderFilters,
    *,
    today: date | None = None,
) -> FinanceSelectableIdsResponse:
    _, calcs = load_all_computed(db, today=today, include_receipts=False, build_payable_items=False)
    filtered = filter_calcs(calcs, filters)
    ids = [calc.finance.id for calc in filtered if calc.selectable]
    return FinanceSelectableIdsResponse(ids=ids, count=len(ids))


def get_order_detail(
    db: Session, finance_order_id: int, *, today: date | None = None
) -> FinanceOrderDetailResponse:
    del today  # 业务日统一在 load_one_computed 内取 today_shanghai()
    _, calc = load_one_computed(db, finance_order_id)
    return build_detail(calc)
