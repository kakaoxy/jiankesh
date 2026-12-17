"""财务订单计算分项纯函数（049 §4.1–4.3）：基数、政策分项、公式与舍入。

`calc.py` 负责整单编排、到期状态与提醒统计；本模块只放可独立测试的分项公式，
列表/详情/结算/提醒/导出仍统一经 `calc.py` 取数（C3 单一来源）。
"""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

from app.core.money_display import format_wan
from app.models.finance import FinanceReceivableSettlement
from app.models.order import FinanceOrder, MortgageOrder

UNREGISTERED_INSTITUTION = "未登记机构"

CENT = Decimal("0.01")
ZERO = Decimal("0")
THOUSAND = Decimal("1000")


RECEIVABLE_ITEM_META: tuple[tuple[str, str, str], ...] = (
    ("company_pub", "对公积分", "（积分比例）"),
    ("company_pri", "对私积分", "（积分比例）"),
    ("company_sub", "对公补贴", ""),
)
PAYABLE_POLICY_KEYS: tuple[tuple[str, str, str, str], ...] = (
    ("stage", "阶段政策", "sales_stage_mode", "sales_stage_value"),
    ("special", "特别政策", "sales_special_mode", "sales_special_value"),
)
RECEIVABLE_ORDER: dict[str, int] = {
    key: index
    for index, key in enumerate(("company_pub", "company_pri", "company_sub", "stage", "special"))
}


def q2(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def fmt_money(value: Decimal) -> str:
    """带千分位的两位金额文本（用于公式/说明文案）。"""
    return f"{q2(value):,.2f}"


def fmt_plain(value: Decimal) -> str:
    """不带千分位的两位金额文本（用于错误文案/审计快照）。"""
    return format(q2(value), "f")


def fmt_rate(value: Decimal) -> str:
    return format(value.normalize(), "f")


def _dec(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


@dataclass
class ReceivableItemCalc:
    key: str
    name: str
    formula: str
    total: Decimal
    paid: Decimal
    outstanding: Decimal
    settled: bool
    settled_at: datetime | None


@dataclass
class PayableItemCalc:
    key: str
    name: str
    formula: str
    amount: Decimal
    included: bool
    tag: str | None


def normalize_institution(raw: str | None) -> str:
    if not raw:
        return UNREGISTERED_INSTITUTION
    name = raw.strip()
    for token in ("股份有限公司", "有限责任公司", "有限公司"):
        name = name.replace(token, "")
    if name.startswith("中国") and len(name) > 4:
        name = name[2:]
    name = name.replace("上海市", "上海")
    return name or UNREGISTERED_INSTITUTION


def _snapshot_rate(snapshot: Mapping[str, Any], key: str) -> Decimal | None:
    """取公司端费率：分档政策优先 matched_tier 覆盖值，否则版本级费率。"""
    tier = snapshot.get("matched_tier")
    if isinstance(tier, Mapping):
        tier_value = _dec(tier.get(key))
        if tier_value is not None:
            return tier_value
    return _dec(snapshot.get(key))


def policy_component(base: Decimal, mode: str | None, value: Decimal | None) -> Decimal:
    if mode == "amount" and value is not None:
        return q2(value)
    if mode == "ratio" and value is not None:
        return q2(base * value / THOUSAND)
    return ZERO


def _raw_policy_component(base: Decimal, mode: str | None, value: Decimal | None) -> Decimal:
    """未舍入的阶段/特别分项：与 sales_policy._compute_policy_total 同口径，求和后只舍入一次。"""
    if mode == "amount" and value is not None:
        return value
    if mode == "ratio" and value is not None:
        return base * value / THOUSAND
    return ZERO


def policy_formula(base: Decimal, mode: str | None, value: Decimal | None) -> str:
    if mode == "amount" and value is not None:
        return "按单一次性计入"
    if mode == "ratio" and value is not None:
        return f"{format_wan(base, unit=True)} × {fmt_rate(value)}‰"
    return "未配置"


def _receivable_items(
    order: MortgageOrder,
    base: Decimal,
    settlements: list[FinanceReceivableSettlement],
) -> tuple[list[ReceivableItemCalc], bool, dict[str, Any]]:
    snapshot = order.policy_snapshot if isinstance(order.policy_snapshot, dict) else {}
    snapshot_missing = not snapshot
    raw_items: list[tuple[str, str, str, Decimal]] = []
    if snapshot:
        for key, name, suffix in RECEIVABLE_ITEM_META:
            rate = _snapshot_rate(snapshot, f"{key}_rate")
            if rate is None:
                continue
            total = q2(base * rate / THOUSAND)
            if total > 0:
                raw_items.append(
                    (key, name, f"{format_wan(base, unit=True)} × {fmt_rate(rate)}‰{suffix}", total)
                )
        for key, name, mode_key, value_key in (
            ("stage", "阶段政策", "stage_mode", "stage_value"),
            ("special", "特别政策", "special_mode", "special_value"),
        ):
            mode = snapshot.get(mode_key)
            value = _dec(snapshot.get(value_key))
            if mode not in ("amount", "ratio") or value is None:
                continue
            total = policy_component(base, mode, value)
            if total > 0:
                raw_items.append((key, name, policy_formula(base, mode, value), total))
    settled_by_key = {row.item_key: row for row in settlements}
    items: list[ReceivableItemCalc] = []
    for key, name, formula, total in raw_items:
        row = settled_by_key.get(key)
        paid = q2(row.amount) if row is not None else ZERO
        outstanding = total - paid
        items.append(
            ReceivableItemCalc(
                key=key,
                name=name,
                formula=formula,
                total=total,
                paid=paid,
                outstanding=outstanding,
                settled=outstanding <= 0,
                settled_at=row.settled_at if row is not None else None,
            )
        )
    return items, snapshot_missing, snapshot


def _sign_estimate(order: MortgageOrder, sign_base: Decimal) -> Decimal | None:
    """签单预估销售政策合计：与签单落库 sales_policy_amount 同口径——原始分项求和后一次 q2。"""
    rate = order.sales_policy_rate
    if rate is None:
        return None
    total = sign_base * rate / THOUSAND
    total += _raw_policy_component(sign_base, order.sales_stage_mode, order.sales_stage_value)
    total += _raw_policy_component(sign_base, order.sales_special_mode, order.sales_special_value)
    if order.sales_pub_subsidy and order.sales_pub_subsidy_rate is not None:
        total += sign_base * order.sales_pub_subsidy_rate / THOUSAND
    return q2(total)


def _payable_items(
    order: MortgageOrder,
    finance: FinanceOrder,
    *,
    disbursed: bool,
    base: Decimal,
    subsidy_rate: Decimal,
    advance_amount: Decimal,
    payable_total: Decimal,
) -> list[PayableItemCalc]:
    # 与 views.build_policy_text 同口径：仅明确 pri 为对私，其余/缺失（历史单）归对公。
    base_name = "对私基础积分" if order.sales_policy_side == "pri" else "对公基础积分"
    display_rate = order.sales_policy_rate if order.sales_policy_rate is not None else ZERO
    base_formula = (
        f"{format_wan(base, unit=True)} × {fmt_rate(display_rate)}‰（积分比例，销售政策二选一）"
    )
    extra: list[PayableItemCalc] = []
    extra_total = ZERO
    for key, name, mode_attr, value_attr in PAYABLE_POLICY_KEYS:
        mode = getattr(order, mode_attr)
        value = getattr(order, value_attr)
        included = mode is not None and value is not None
        amount = policy_component(base, mode, value) if included else ZERO
        item = PayableItemCalc(
            key=key,
            name=name,
            formula=policy_formula(base, mode, value),
            amount=amount,
            included=included,
            tag=None,
        )
        extra.append(item)
        extra_total += item.amount
    if order.sales_pub_subsidy and order.sales_pub_subsidy_rate is not None:
        legacy_rate = order.sales_pub_subsidy_rate
        item = PayableItemCalc(
            key="legacy_pub_subsidy",
            name="历史对公补贴",
            formula=f"{format_wan(base, unit=True)} × {fmt_rate(legacy_rate)}‰（历史）",
            amount=q2(base * legacy_rate / THOUSAND),
            included=True,
            tag="历史对公补贴",
        )
        extra.append(item)
        extra_total += item.amount
    advance_included = bool(finance.advance_subsidy)
    if advance_included:
        suffix = "（财务已标记垫付，可配置）" if disbursed else "（财务已标记垫付，按签单商贷预估）"
        advance_formula = f"{format_wan(base, unit=True)} × {fmt_rate(subsidy_rate)}‰{suffix}"
    else:
        advance_formula = "财务未标记垫付"
    advance_item = PayableItemCalc(
        key="advance_subsidy",
        name="垫付补贴",
        formula=advance_formula,
        amount=advance_amount,
        included=advance_included,
        tag="垫付政策" if advance_included else None,
    )
    extra.append(advance_item)
    extra_total += advance_item.amount
    # 与 sum((item.amount for item in extra), ZERO) 相同的逐项累加顺序（stage→special→
    # legacy→advance），避免每次生成器 + sum 的固定开销，结果与舍入完全一致。
    base_amount = q2(payable_total - extra_total)
    base_item = PayableItemCalc(
        key="base",
        name=base_name,
        formula=base_formula,
        amount=base_amount,
        included=True,
        tag=None,
    )
    return [base_item, *extra]


def _snapshot_version(snapshot: Mapping[str, Any]) -> int | None:
    value = snapshot.get("version_no")
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _snapshot_effective_from(snapshot: Mapping[str, Any]) -> date | None:
    value = snapshot.get("effective_from")
    if isinstance(value, date):
        return value
    if isinstance(value, str) and value:
        try:
            return date.fromisoformat(value[:10])
        except ValueError:
            return None
    return None
