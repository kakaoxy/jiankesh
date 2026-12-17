"""贷款类金额的万元阅读格式（050）。仅用于展示文案，不得参与业务计算。"""

from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

_HUNDREDTH_WAN = Decimal("0.01")
_WAN = Decimal("10000")


def format_wan(value: Decimal | int | str | None, *, unit: bool = False) -> str:
    """元值 → 最多两位小数、去尾零、四舍五入到 0.01 万的阅读文本。"""
    if value is None:
        return "—"
    try:
        amount = value if isinstance(value, Decimal) else Decimal(str(value))
    except (InvalidOperation, ValueError):
        return "—"
    if not amount.is_finite():
        return "—"
    suffix = "万" if unit else ""
    if amount == 0:
        return f"0{suffix}"
    rounded = (abs(amount) / _WAN).quantize(_HUNDREDTH_WAN, rounding=ROUND_HALF_UP)
    if rounded == 0:
        return (">-0.01" if amount < 0 else "<0.01") + suffix
    text = f"{rounded:,.2f}".rstrip("0").rstrip(".")
    return f"{'-' if amount < 0 else ''}{text}{suffix}"


def yuan_to_wan_value(value: Decimal) -> Decimal:
    """导出数值单元格换算：保留原精度，由单元格格式控制两位小数显示。"""
    return value / _WAN
