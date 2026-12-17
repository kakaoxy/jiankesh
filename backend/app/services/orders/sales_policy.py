"""销售政策结构化：解析银行政策、校验选项、计算合计与生成文本（spec 014）。"""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import MortgageOrder
from app.schemas.bank import PolicyRateTier, PolicySummary
from app.services.banks import resolve_policy

THOUSAND = Decimal("1000")
CENT = Decimal("0.01")


@dataclass(frozen=True)
class SalesPolicySelection:
    """一次派单选定的销售政策明细与锁定金额。"""

    side: str
    rate: Decimal
    stage_mode: str | None
    stage_value: Decimal | None
    special_mode: str | None
    special_value: Decimal | None
    amount: Decimal
    version_no: int


def _format_decimal(value: Decimal) -> str:
    """去掉无意义尾零，避免 6.500‰ / 300.00 元这类展示。"""
    return format(value.normalize(), "f")


def format_rate(value: Decimal) -> str:
    return _format_decimal(value)


def format_policy_value(mode: str, value: Decimal) -> str:
    if mode == "amount":
        return f"{_format_decimal(value)} 元/单"
    return f"{_format_decimal(value)}‰"


def _side_rate(summary: PolicySummary, tier: PolicyRateTier | None, side: str) -> Decimal:
    if tier is not None:
        value = tier.pub_rate if side == "pub" else tier.pri_rate
        if value is not None:
            return value
    value = summary.pub_rate if side == "pub" else summary.pri_rate
    if value is None:
        label = "对公" if side == "pub" else "对私"
        raise AppError(
            f"该机构未配置{label}费率",
            code=42241,
            status_code=422,
            field_errors={"sales_policy_side": f"该机构未配置{label}费率"},
        )
    return value


def _policy_amount(loan_amount: Decimal, mode: str, value: Decimal) -> Decimal:
    if mode == "amount":
        return value
    return loan_amount * value / THOUSAND


def _compute_policy_total(
    loan_amount: Decimal,
    base_rate: Decimal,
    legacy_pub_subsidy_rate: Decimal | None,
    *,
    stage_mode: str | None = None,
    stage_value: Decimal | None = None,
    special_mode: str | None = None,
    special_value: Decimal | None = None,
) -> Decimal:
    """分项原始值求和后只舍入一次，避免旧版逐项舍入产生分差。"""
    base = loan_amount * base_rate / THOUSAND
    subsidy = (
        loan_amount * legacy_pub_subsidy_rate / THOUSAND
        if legacy_pub_subsidy_rate is not None
        else Decimal("0")
    )
    stage = (
        _policy_amount(loan_amount, stage_mode, stage_value)
        if stage_mode is not None and stage_value is not None
        else Decimal("0")
    )
    special = (
        _policy_amount(loan_amount, special_mode, special_value)
        if special_mode is not None and special_value is not None
        else Decimal("0")
    )
    return (base + subsidy + stage + special).quantize(CENT, rounding=ROUND_HALF_UP)


def compute_sales_policy_amount(
    loan_amount: Decimal,
    base_rate: Decimal,
    *,
    stage_mode: str | None = None,
    stage_value: Decimal | None = None,
    special_mode: str | None = None,
    special_value: Decimal | None = None,
) -> Decimal:
    """按元计算销售政策合计，统一 2 位小数四舍五入。"""
    return _compute_policy_total(
        loan_amount,
        base_rate,
        None,
        stage_mode=stage_mode,
        stage_value=stage_value,
        special_mode=special_mode,
        special_value=special_value,
    )


def compute_legacy_sales_policy_amount(
    loan_amount: Decimal,
    base_rate: Decimal,
    legacy_pub_subsidy_rate: Decimal | None,
    *,
    stage_mode: str | None = None,
    stage_value: Decimal | None = None,
    special_mode: str | None = None,
    special_value: Decimal | None = None,
) -> Decimal:
    """仅旧已签单订单放款重算使用：保留当时锁定的对公补贴，不改写历史应付。"""
    return _compute_policy_total(
        loan_amount,
        base_rate,
        legacy_pub_subsidy_rate,
        stage_mode=stage_mode,
        stage_value=stage_value,
        special_mode=special_mode,
        special_value=special_value,
    )


def resolve_sales_policy(
    db: Session,
    *,
    branch_id: int,
    policy_date: date,
    loan_amount: Decimal,
    side: str,
    stage_applied: bool,
    special_applied: bool,
) -> SalesPolicySelection:
    """解析派单日政策并校验选项；失败抛 42233/42241，调用前不写订单。"""
    # 纯公积金等基数为 0 的场景不参与分档金额匹配：不传金额取版本级摘要，
    # 否则最低档 >0 的分档政策会把合法纯公积金订单误判为未匹配/缺档位费率。
    zero_base = loan_amount <= 0
    result = resolve_policy(db, branch_id, policy_date, None if zero_base else loan_amount)
    if result.matched is None:
        raise AppError(
            f"未匹配到银行政策：{result.message}",
            code=42233,
            status_code=422,
            field_errors={"sales_policy_side": "未匹配到银行政策"},
        )
    summary = result.matched
    if zero_base and result.matched_tier is None and summary.rate_tiers:
        # 分档政策无版本级费率；基数恒为 0，费率取 0 仅用于快照/文案占位。
        rate = Decimal("0")
    else:
        rate = _side_rate(summary, result.matched_tier, side)

    stage_mode = summary.stage_mode
    stage_value = summary.stage_value
    if stage_applied and (stage_mode is None or stage_value is None):
        raise AppError(
            "该机构当前政策未配置阶段政策",
            code=42241,
            status_code=422,
            field_errors={"sales_policy_side": "该机构当前政策未配置阶段政策"},
        )

    special_mode = summary.special_mode
    special_value = summary.special_value
    if special_applied and (special_mode is None or special_value is None):
        raise AppError(
            "该机构当前政策未配置特别政策",
            code=42241,
            status_code=422,
            field_errors={"sales_policy_side": "该机构当前政策未配置特别政策"},
        )

    amount = compute_sales_policy_amount(
        loan_amount,
        rate,
        stage_mode=stage_mode if stage_applied else None,
        stage_value=stage_value if stage_applied else None,
        special_mode=special_mode if special_applied else None,
        special_value=special_value if special_applied else None,
    )
    return SalesPolicySelection(
        side=side,
        rate=rate,
        stage_mode=stage_mode if stage_applied else None,
        stage_value=stage_value if stage_applied else None,
        special_mode=special_mode if special_applied else None,
        special_value=special_value if special_applied else None,
        amount=amount,
        version_no=summary.version_no,
    )


def compose_sales_policy_text(selection: SalesPolicySelection) -> str:
    """生成订单文本快照；保留给详情/签单/历史展示，结构化字段才是准。"""
    side_label = "对公" if selection.side == "pub" else "对私"
    parts = [f"{side_label} {format_rate(selection.rate)}‰"]
    if selection.stage_mode is not None and selection.stage_value is not None:
        parts.append(f"阶段政策 {format_policy_value(selection.stage_mode, selection.stage_value)}")
    if selection.special_mode is not None and selection.special_value is not None:
        parts.append(
            f"特别政策 {format_policy_value(selection.special_mode, selection.special_value)}"
        )
    return " · ".join(parts)[:200]


def apply_sales_policy(order: MortgageOrder, selection: SalesPolicySelection) -> None:
    """把锁定明细写入订单；文本同步生成。"""
    order.sales_policy_side = selection.side
    order.sales_policy_rate = selection.rate
    # 员工端取消对公补贴：旧列保留只读留档，新签单一律清空。
    order.sales_pub_subsidy = False
    order.sales_pub_subsidy_rate = None
    order.sales_stage_mode = selection.stage_mode
    order.sales_stage_value = selection.stage_value
    order.sales_special_mode = selection.special_mode
    order.sales_special_value = selection.special_value
    order.sales_policy_amount = selection.amount
    order.sales_policy_version_no = selection.version_no
    order.sales_policy = compose_sales_policy_text(selection)
