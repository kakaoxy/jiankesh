"""绩效佣金的只读展示派生：批卡聚合与批次视图辅助（不写库）。"""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any

from app.models import FinanceReceipt, MortgageOrder
from app.services.finance.calc import ComputedOrder
from app.services.performance.model import NAME_FALLBACK, Derived, OrderResult, month_label


def batch_key_for_receipt(receipt: FinanceReceipt) -> str:
    if receipt.import_batch_id is not None:
        return f"imp:{receipt.import_batch_id}"
    return f"rcpt:{receipt.id}"


def _bank_label(calc: ComputedOrder | None, order: MortgageOrder) -> str:
    if calc is not None:
        return calc.bank_name or calc.institution_name or NAME_FALLBACK
    return order.bank_short_name or order.bank_full_name or order.bank_branch_name or NAME_FALLBACK


def build_employee_options(data: Derived) -> list[tuple[int, str, list[str]]]:
    return data.employee_options()


def current_batch_cards(data: Derived) -> list[dict[str, Any]]:
    """按使订单对公积分结清的到账批聚合（对公积分行→回款→导入批/单笔批）。"""
    grouped: dict[str, list[OrderResult]] = {}
    for result in data.order_results:
        if result.batch_key is not None:
            grouped.setdefault(result.batch_key, []).append(result)
    cards: list[dict[str, Any]] = []
    for key, rows in grouped.items():
        dates = sorted({r.batch_date for r in rows if r.batch_date is not None})
        min_date = dates[0] if dates else None
        max_date = dates[-1] if dates else None
        if min_date is None:
            date_label = "—"
        elif min_date == max_date:
            date_label = min_date.isoformat()
        else:
            date_label = f"{min_date.isoformat()} 至 {max_date.isoformat()}"
        banks = []
        for r in rows:
            if r.bank_label and r.bank_label not in banks:
                banks.append(r.bank_label)
        if len(banks) == 0:
            bank_label = "—"
        elif len(banks) <= 2:
            bank_label = "、".join(banks)
        else:
            bank_label = f"{len(banks)} 家银行"
        months = []
        month_labels = []
        for r in rows:
            if r.month not in months:
                months.append(r.month)
                month_labels.append(month_label(r.month))
        cards.append(
            {
                "batch_key": key,
                "batch_no": rows[0].batch_no or "—",
                "batch_date": min_date,
                "batch_date_label": date_label,
                "bank_label": bank_label,
                "month_tag": " + ".join(month_labels) + (" · 跨月" if len(months) > 1 else ""),
                "is_cross_month": len(months) > 1,
                "order_count": len(rows),
                "rows": sorted(rows, key=lambda r: (r.order.sign_date or date.min, r.order.id)),
                "pending_amount": sum(
                    e.pending_cents for r in rows for e in r.entries if e.pending_cents > 0
                ),
                "settled_amount": sum(e.original_settled_cents for r in rows for e in r.entries),
            }
        )
    cards.sort(key=lambda c: (c["batch_date"] or date.min, c["batch_no"]), reverse=True)
    return cards


def build_order_entries_text(result: OrderResult) -> str:
    parts = [
        f"{e.person_name} "
        f"{e.original_rate_label if e.ghost and e.original_rate_label else e.rate_label}"
        for e in result.entries
        if e.role == "sales"
    ]
    return "；".join(parts) if parts else "按单规则（跟单/接待/管理）"


def employee_role_labels(roles: list[str]) -> str:
    return "、".join(roles) if roles else "员工"


def now_utc() -> datetime:
    return datetime.now(UTC)
