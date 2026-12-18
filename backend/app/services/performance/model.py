"""绩效佣金计算核心。

金额计算以整数分为单位（目标/分摊/台账求和），输出层再转十进制字符串。
本模块只读业务事实并组装派生数据，不写数据库；写操作在 writes.py。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.models import (
    FinanceImportBatch,
    FinanceReceipt,
    FinanceReceivableSettlement,
    MortgageOrder,
    PerformanceBatch,
    PerformanceLedgerEntry,
    PerformanceManagerAssignment,
    PerformanceOrderLock,
    PerformancePayout,
    PerformanceRuleVersion,
)
from app.services.finance.calc import ComputedOrder

ROLE_LABELS = {
    "sales": "销售",
    "follower": "跟单",
    "receptionist": "接待",
    "manager": "管理",
}
ROLE_ORDER = {"sales": 0, "follower": 1, "receptionist": 2, "manager": 3}
NAME_FALLBACK = "未登记"

CODE_NOT_FOUND = 40404
CODE_PREVIEW_STALE = 40960
CODE_RULE_LOCKED = 40961
CODE_MANAGER_LOCKED = 40962
CODE_VERSION_CONFLICT = 40963
CODE_OWNERSHIP_LOCKED = 40964
CODE_BEFORE_START = 40965
CODE_INPUT_INVALID = 42265


def half_up_div(n: int, d: int) -> int:
    """整数除法，四舍五入（half-up），支持负数分子。"""
    if d <= 0:
        raise ValueError("divisor must be positive")
    if n < 0:
        return -half_up_div(-n, d)
    q, r = divmod(n, d)
    return q + (1 if r * 2 >= d else 0)


def allocate(total: int, weights: list[int]) -> list[int]:
    """最大余数法将整数分总额分摊到权重；余数相同按输入顺序稳定排序。"""
    if not weights:
        return []
    weight_sum = sum(weights)
    if total == 0 or weight_sum == 0:
        return [0 for _ in weights]
    rows = []
    allocated = 0
    for i, w in enumerate(weights):
        prod = total * w
        floor, rem = divmod(prod, weight_sum)
        rows.append((i, floor, rem))
        allocated += floor
    remaining = total - allocated
    order = sorted(rows, key=lambda r: (-r[2], r[0]))
    result = [r[1] for r in rows]
    for k in range(remaining):
        result[order[k % len(order)][0]] += 1
    return result


def to_cents(value: Decimal | None) -> int:
    if value is None:
        return 0
    return int((value * Decimal("100")).to_integral_value(rounding=ROUND_HALF_UP))


def from_cents(cents: int) -> Decimal:
    return (Decimal(cents) / Decimal(100)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def rate_micro(rate: Decimal) -> int:
    return int((rate * Decimal("1000000")).to_integral_value(rounding=ROUND_HALF_UP))


def month_start(value: date | str) -> date:
    if isinstance(value, str):
        year, month = value.split("-")[:2]
        return date(int(year), int(month), 1)
    return value.replace(day=1)


def month_key(value: date | str) -> str:
    d = month_start(value)
    return f"{d.year:04d}-{d.month:02d}"


def month_label(value: date | str) -> str:
    d = month_start(value)
    return f"{d.year} 年 {d.month} 月"


def rate_text(rate: Decimal | float | int) -> str:
    dec = Decimal(str(rate)).normalize()
    return format(dec, "f")


def fmt_yuan(cents: int, sign: bool = False) -> str:
    dec = from_cents(cents)
    negative = cents < 0
    abs_text = f"{abs(dec):,.2f}"
    prefix = "−" if negative else ("+" if sign and cents > 0 else "")
    return f"{prefix}¥{abs_text}"


def fmt_wan(cents: int, max_digits: int = 6) -> str:
    value = Decimal(cents) / Decimal("1000000")
    text = f"{value:,.{max_digits}f}"
    whole, _, frac = text.partition(".")
    frac = frac.rstrip("0")
    frac = frac.ljust(2, "0") if max_digits >= 2 else frac
    return f"{whole}.{frac} 万" if frac else f"{whole} 万"


def fmt_pct_bp(bp: int) -> str:
    value = (Decimal(bp) / Decimal(100)).quantize(Decimal("0.01")).normalize()
    return f"{format(value, 'f')}%"


def _rule_tiers(rule: PerformanceRuleVersion) -> list[tuple[int | None, int]]:
    tiers = []
    for raw in rule.sales_tiers or []:
        up_to = raw.get("up_to_amount")
        up_cents = None if up_to in (None, "") else to_cents(Decimal(str(up_to)))
        tiers.append((up_cents, rate_micro(Decimal(str(raw.get("rate", "0"))))))
    return tiers


def _applicable_rule(
    rules: list[PerformanceRuleVersion], month: date
) -> PerformanceRuleVersion | None:
    hit = None
    for rule in rules:
        if rule.effective_month <= month and (
            hit is None or rule.effective_month >= hit.effective_month
        ):
            hit = rule
    return hit


def _sales_tier(
    tiers: list[tuple[int | None, int]], total_weight: int
) -> tuple[int | None, int] | None:
    for up_to, rate_m in tiers:
        if up_to is None or total_weight <= up_to * 10000:
            return up_to, rate_m
    return None


@dataclass
class Parties:
    primary_id: int | None = None
    primary_name: str | None = None
    secondary_id: int | None = None
    secondary_name: str | None = None
    secondary_bp: int = 0
    follower_id: int | None = None
    follower_name: str | None = None
    receiver_id: int | None = None
    receiver_name: str | None = None


@dataclass
class Entry:
    key: str
    order_id: int
    month: str
    person_id: int
    person_name: str
    role: str
    target_cents: int = 0
    eligible_cents: int = 0
    recognized_cents: int = 0
    pending_cents: int = 0
    original_settled_cents: int = 0
    adjustment_cents: int = 0
    original_rate_label: str | None = None
    rate_label: str = "—"
    note: str | None = None
    base_allocated_cents: int | None = None
    base_company_cents: int | None = None
    ghost: bool = False
    touched: bool = False
    point_changed: bool = False
    point_display: str = ""

    @property
    def role_label(self) -> str:
        return ROLE_LABELS.get(self.role, self.role)


@dataclass
class SalesMonthInfo:
    month: str
    person_id: int
    person_name: str
    base_cents: int
    tier_rate: Decimal | None
    point_label: str
    point_note: str
    info_kind: str = "sales"


@dataclass
class OrderResult:
    order: MortgageOrder
    month: str
    sign_cents: int
    eligible: bool
    has_public_item: bool
    public_settled: bool
    status_code: str
    status_label: str
    status_tone: str
    entries: list[Entry] = field(default_factory=list)
    target_cents: int = 0
    eligible_cents: int = 0
    recognized_cents: int = 0
    pending_cents: int = 0
    adjustment_cents: int = 0
    locked: bool = False
    batch_key: str | None = None
    batch_no: str | None = None
    batch_date: date | None = None
    bank_label: str | None = None


@dataclass
class PlanLine:
    key: str
    order_id: int
    month: str
    person_id: int
    person_name: str
    role: str
    kind: str
    delta_cents: int
    rate_label: str
    original_rate_label: str | None = None
    note: str | None = None

    @property
    def role_label(self) -> str:
        return ROLE_LABELS.get(self.role, self.role)


@dataclass
class PlanPerson:
    person_id: int
    person_name: str
    delta_cents: int
    debt_before_cents: int
    withheld_cents: int
    paid_cents: int


@dataclass
class Plan:
    selected: list[Entry]
    lines: list[PlanLine]
    groups: list[dict[str, Any]]
    people: list[PlanPerson]
    total_delta_cents: int
    total_withheld_cents: int
    total_paid_cents: int
    selected_count: int
    order_count: int
    token: str


@dataclass
class Derived:
    rules: list[PerformanceRuleVersion]
    start_month: date | None
    orders: list[MortgageOrder]
    active_orders: list[MortgageOrder]
    months: list[str]
    computed: dict[int, ComputedOrder]
    ledger: list[PerformanceLedgerEntry]
    ledger_by_key: dict[str, list[PerformanceLedgerEntry]]
    entries: list[Entry]
    entries_by_key: dict[str, Entry]
    entries_by_order: dict[int, list[Entry]]
    sales_infos: list[SalesMonthInfo]
    order_results: list[OrderResult]
    order_by_id: dict[int, MortgageOrder]
    order_results_by_id: dict[int, OrderResult]
    accounts: dict[int, int]
    locks: dict[int, PerformanceOrderLock]
    managers: dict[str, PerformanceManagerAssignment]
    batches: list[PerformanceBatch]
    payouts: list[PerformancePayout]
    public_by_finance: dict[int, FinanceReceivableSettlement]
    receipt_by_id: dict[int, FinanceReceipt]
    import_batch_by_id: dict[int, FinanceImportBatch]

    def employee_options(self) -> list[tuple[int, str, list[str]]]:
        roles: dict[int, set[str]] = {}
        names: dict[int, str] = {}
        for e in self.entries:
            if e.person_id:
                roles.setdefault(e.person_id, set()).add(e.role)
                names.setdefault(e.person_id, e.person_name)
        for info in self.sales_infos:
            roles.setdefault(info.person_id, set()).add("sales")
            names.setdefault(info.person_id, info.person_name)
        for assignment in self.managers.values():
            if self.start_month is not None and assignment.month >= self.start_month:
                roles.setdefault(assignment.manager_user_id, set()).add("manager")
                names.setdefault(assignment.manager_user_id, assignment.manager_name)
        return [
            (
                pid,
                names.get(pid, str(pid)),
                [ROLE_LABELS[r] for r in sorted(roles[pid], key=lambda x: ROLE_ORDER[x])],
            )
            for pid in roles
        ]


def _parties(order: MortgageOrder, lock: PerformanceOrderLock | None) -> Parties:
    if lock is not None:
        sec_id = lock.secondary_sales_id
        if sec_id == lock.primary_sales_id:
            sec_id = None
        bp = lock.secondary_share_bp if sec_id else 0
        if bp <= 0 or bp >= 10000:
            sec_id, bp = None, 0
        return Parties(
            primary_id=lock.primary_sales_id,
            primary_name=lock.primary_sales_name,
            secondary_id=sec_id,
            secondary_name=lock.secondary_sales_name if sec_id else None,
            secondary_bp=bp if sec_id else 0,
            follower_id=lock.follower_id,
            follower_name=lock.follower_name,
            receiver_id=lock.receiver_id,
            receiver_name=lock.receiver_name,
        )
    sec_id = order.secondary_sales_id
    bp = 0
    if sec_id is not None and order.secondary_sales_contribution_percent is not None:
        bp = int(
            (order.secondary_sales_contribution_percent * Decimal(100)).to_integral_value(
                rounding=ROUND_HALF_UP
            )
        )
    if sec_id == order.sales_id or bp <= 0 or bp >= 10000:
        sec_id, bp = None, 0
    return Parties(
        primary_id=order.sales_id,
        primary_name=order.sales_name,
        secondary_id=sec_id,
        secondary_name=order.secondary_sales_name if sec_id else None,
        secondary_bp=bp if sec_id else 0,
        follower_id=order.follow_up_id,
        follower_name=order.follow_up_name,
        receiver_id=order.receiver_id,
        receiver_name=order.receiver_name,
    )
