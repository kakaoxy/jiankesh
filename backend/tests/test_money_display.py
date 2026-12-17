"""贷款类金额的万元阅读格式（050）。"""

from decimal import Decimal

from app.core.money_display import format_wan, yuan_to_wan_value


def test_format_wan_shared_vectors():
    assert format_wan(Decimal("1000000")) == "100"
    assert format_wan(Decimal("1250000.00")) == "125"
    assert format_wan(Decimal("1234567.89")) == "123.46"
    assert format_wan(Decimal("1234500")) == "123.45"
    assert format_wan(Decimal("1234550")) == "123.46"
    assert format_wan(Decimal("1234500000"), unit=True) == "123,450万"


def test_format_wan_zero_empty_and_small_values():
    assert format_wan(Decimal("0")) == "0"
    assert format_wan(None) == "—"
    assert format_wan("invalid") == "—"
    assert format_wan(Decimal("50"), unit=True) == "0.01万"
    assert format_wan(Decimal("49.99"), unit=True) == "<0.01万"
    assert format_wan(Decimal("-49.99"), unit=True) == ">-0.01万"
    assert format_wan(Decimal("-1250000"), unit=True) == "-125万"


def test_export_keeps_exact_wan_value():
    assert yuan_to_wan_value(Decimal("2750000.00")) == Decimal("275")
    assert yuan_to_wan_value(Decimal("1234567.89")) == Decimal("123.456789")
