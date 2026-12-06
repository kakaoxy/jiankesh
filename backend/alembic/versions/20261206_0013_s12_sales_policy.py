"""派单销售政策结构化与合计（spec 014）。

Revision ID: 20261206_0013
Revises: 20261206_0012
Create Date: 2026-12-06

幂等：列/CHECK 存在则跳过。历史订单保留全空，读取时按文本降级。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261206_0013"
down_revision: str | None = "20261206_0012"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def _columns(table_name: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns(table_name)}


def _check_names(table_name: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {constraint["name"] for constraint in inspector.get_check_constraints(table_name)}


def _add_check(table_name: str, name: str, condition: str) -> None:
    if name not in _check_names(table_name):
        op.create_check_constraint(op.f(name), table_name, condition)


def upgrade() -> None:
    """加销售政策结构化字段与一致性约束。"""
    columns = _columns("mortgage_orders")
    for name, type_ in (
        ("sales_policy_side", sa.String(4)),
        ("sales_policy_rate", sa.Numeric(6, 3)),
        ("sales_pub_subsidy", sa.Boolean()),
        ("sales_pub_subsidy_rate", sa.Numeric(6, 3)),
        ("sales_stage_mode", sa.String(8)),
        ("sales_stage_value", sa.Numeric(12, 2)),
        ("sales_special_mode", sa.String(8)),
        ("sales_special_value", sa.Numeric(12, 2)),
        ("sales_policy_amount", sa.Numeric(14, 2)),
        ("sales_policy_version_no", sa.Integer()),
    ):
        if name not in columns:
            nullable = name != "sales_pub_subsidy"
            server_default = sa.text("false") if not nullable else None
            op.add_column(
                "mortgage_orders",
                sa.Column(name, type_, nullable=nullable, server_default=server_default),
            )

    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_policy_side",
        "sales_policy_side IS NULL OR sales_policy_side IN ('pub', 'pri')",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_policy_required",
        "(sales_policy_side IS NULL AND sales_policy_rate IS NULL "
        "AND sales_policy_amount IS NULL AND sales_policy_version_no IS NULL) "
        "OR (sales_policy_side IS NOT NULL AND sales_policy_rate IS NOT NULL "
        "AND sales_policy_amount IS NOT NULL AND sales_policy_version_no IS NOT NULL)",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_pub_subsidy_rule",
        "(NOT sales_pub_subsidy AND sales_pub_subsidy_rate IS NULL) "
        "OR (sales_pub_subsidy AND sales_policy_side = 'pub' "
        "AND sales_pub_subsidy_rate IS NOT NULL)",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_policy_rate",
        "sales_policy_rate IS NULL OR (sales_policy_rate > 0 AND sales_policy_rate <= 30)",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_pub_subsidy_rate",
        "sales_pub_subsidy_rate IS NULL "
        "OR (sales_pub_subsidy_rate > 0 AND sales_pub_subsidy_rate <= 30)",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_stage_mode",
        "sales_stage_mode IS NULL OR sales_stage_mode IN ('amount', 'ratio')",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_stage_pair",
        "(sales_stage_mode IS NULL AND sales_stage_value IS NULL) "
        "OR (sales_stage_mode IS NOT NULL AND sales_stage_value IS NOT NULL)",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_stage_value",
        "sales_stage_value IS NULL OR sales_stage_value > 0",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_special_mode",
        "sales_special_mode IS NULL OR sales_special_mode IN ('amount', 'ratio')",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_special_pair",
        "(sales_special_mode IS NULL AND sales_special_value IS NULL) "
        "OR (sales_special_mode IS NOT NULL AND sales_special_value IS NOT NULL)",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_special_value",
        "sales_special_value IS NULL OR sales_special_value > 0",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_policy_amount",
        "sales_policy_amount IS NULL OR sales_policy_amount >= 0",
    )
    _add_check(
        "mortgage_orders",
        "ck_mortgage_orders_sales_policy_version_no",
        "sales_policy_version_no IS NULL OR sales_policy_version_no > 0",
    )


def downgrade() -> None:
    """回滚：删结构化列；PG 会随列删除相关 CHECK。"""
    columns = _columns("mortgage_orders")
    for name in (
        "sales_policy_side",
        "sales_policy_rate",
        "sales_pub_subsidy",
        "sales_pub_subsidy_rate",
        "sales_stage_mode",
        "sales_stage_value",
        "sales_special_mode",
        "sales_special_value",
        "sales_policy_amount",
        "sales_policy_version_no",
    ):
        if name in columns:
            op.drop_column("mortgage_orders", name)
