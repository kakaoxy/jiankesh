from decimal import Decimal

from app.services.orders.sales_policy import (
    compute_legacy_sales_policy_amount,
    compute_sales_policy_amount,
)


def test_sales_policy_amount_with_user_example():
    amount = compute_sales_policy_amount(
        Decimal("2000000"),
        Decimal("6"),
        stage_mode="amount",
        stage_value=Decimal("500"),
        special_mode="ratio",
        special_value=Decimal("0.7"),
    )
    assert amount == Decimal("13900.00")


def test_sales_policy_amount_base_only():
    assert compute_sales_policy_amount(Decimal("2000000"), Decimal("6.5")) == Decimal("13000.00")


def test_sales_policy_amount_with_ratio_stage_and_amount_special():
    amount = compute_sales_policy_amount(
        Decimal("2000000"),
        Decimal("6"),
        stage_mode="ratio",
        stage_value=Decimal("0.3"),
        special_mode="amount",
        special_value=Decimal("500"),
    )
    assert amount == Decimal("13100.00")


def test_legacy_sales_policy_amount_keeps_locked_subsidy_for_old_orders():
    amount = compute_legacy_sales_policy_amount(
        Decimal("2000000"),
        Decimal("6"),
        Decimal("0.5"),
        stage_mode="ratio",
        stage_value=Decimal("0.3"),
        special_mode="amount",
        special_value=Decimal("500"),
    )
    assert amount == Decimal("14100.00")


def test_sales_policy_amount_rounds_half_up_to_cents():
    assert compute_sales_policy_amount(Decimal("3333300"), Decimal("7.5")) == Decimal("24999.75")


def test_sales_policy_amount_uses_disbursement_commercial_base():
    """033 M1：返佣结算基数为放款商贷额（签单 200 万预估 → 放款 180 万结算）。"""
    assert compute_sales_policy_amount(Decimal("1800000"), Decimal("6.5")) == Decimal("11700.00")
