"""银行政策双端返点与阶段/特别政策结构化（spec 003）。

Revision ID: 20261206_0012
Revises: 20261205_0011
Create Date: 2026-12-06

幂等：列/CHECK 存在则跳过。升级先把旧自由文本回填到 `stage_note` / `special_note`，
再删除 `stage_reward` / `stage_reward_note` / `opening_reward`；降级反向补回文本列。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261206_0012"
down_revision: str | None = "20261205_0011"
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
    """加公司端返点与阶段/特别结构化列，回填旧文本后删除旧列。"""
    columns = _columns("bank_policy_versions")
    for name, type_ in (
        ("company_pub_rate", sa.Numeric(6, 3)),
        ("company_pri_rate", sa.Numeric(6, 3)),
        ("company_sub_rate", sa.Numeric(6, 3)),
        ("stage_mode", sa.String(10)),
        ("stage_value", sa.Numeric(12, 2)),
        ("stage_note", sa.String(200)),
        ("special_mode", sa.String(10)),
        ("special_value", sa.Numeric(12, 2)),
        ("special_note", sa.String(200)),
    ):
        if name not in columns:
            op.add_column("bank_policy_versions", sa.Column(name, type_, nullable=True))

    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_company_pub_rate",
        "company_pub_rate IS NULL OR (company_pub_rate > 0 AND company_pub_rate <= 30)",
    )
    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_company_pri_rate",
        "company_pri_rate IS NULL OR (company_pri_rate > 0 AND company_pri_rate <= 30)",
    )
    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_company_sub_rate",
        "company_sub_rate IS NULL OR (company_sub_rate > 0 AND company_sub_rate <= 30)",
    )
    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_stage_mode",
        "stage_mode IS NULL OR stage_mode IN ('amount', 'ratio')",
    )
    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_stage_pair",
        "(stage_mode IS NULL AND stage_value IS NULL)"
        " OR (stage_mode IS NOT NULL AND stage_value IS NOT NULL)",
    )
    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_stage_value",
        "stage_value IS NULL OR stage_value > 0",
    )
    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_special_mode",
        "special_mode IS NULL OR special_mode IN ('amount', 'ratio')",
    )
    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_special_pair",
        "(special_mode IS NULL AND special_value IS NULL)"
        " OR (special_mode IS NOT NULL AND special_value IS NOT NULL)",
    )
    _add_check(
        "bank_policy_versions",
        "ck_bank_policy_versions_special_value",
        "special_value IS NULL OR special_value > 0",
    )

    columns = _columns("bank_policy_versions")
    if "stage_reward" in columns and "stage_reward_note" in columns:
        op.execute(
            sa.text(
                "UPDATE bank_policy_versions SET stage_note = "
                "LEFT(COALESCE(stage_reward_note, stage_reward), 200) "
                "WHERE stage_note IS NULL"
            )
        )
    elif "stage_reward" in columns:
        op.execute(
            sa.text(
                "UPDATE bank_policy_versions SET stage_note = LEFT(stage_reward, 200) "
                "WHERE stage_note IS NULL"
            )
        )
    elif "stage_reward_note" in columns:
        op.execute(
            sa.text(
                "UPDATE bank_policy_versions SET stage_note = LEFT(stage_reward_note, 200) "
                "WHERE stage_note IS NULL"
            )
        )
    if "opening_reward" in columns:
        op.execute(
            sa.text(
                "UPDATE bank_policy_versions SET special_note = LEFT(opening_reward, 200) "
                "WHERE special_note IS NULL"
            )
        )
    for name in ("stage_reward", "stage_reward_note", "opening_reward"):
        if name in _columns("bank_policy_versions"):
            op.drop_column("bank_policy_versions", name)

    tier_columns = _columns("bank_policy_rate_tiers")
    if "company_pub_rate" not in tier_columns:
        op.add_column(
            "bank_policy_rate_tiers",
            sa.Column("company_pub_rate", sa.Numeric(6, 3), nullable=True),
        )
    if "company_pri_rate" not in tier_columns:
        op.add_column(
            "bank_policy_rate_tiers",
            sa.Column("company_pri_rate", sa.Numeric(6, 3), nullable=True),
        )
    if "company_sub_rate" not in tier_columns:
        op.add_column(
            "bank_policy_rate_tiers",
            sa.Column("company_sub_rate", sa.Numeric(6, 3), nullable=True),
        )
    _add_check(
        "bank_policy_rate_tiers",
        "ck_bank_policy_rate_tiers_company_pub_rate",
        "company_pub_rate IS NULL OR (company_pub_rate > 0 AND company_pub_rate <= 30)",
    )
    _add_check(
        "bank_policy_rate_tiers",
        "ck_bank_policy_rate_tiers_company_pri_rate",
        "company_pri_rate IS NULL OR (company_pri_rate > 0 AND company_pri_rate <= 30)",
    )
    _add_check(
        "bank_policy_rate_tiers",
        "ck_bank_policy_rate_tiers_company_sub_rate",
        "company_sub_rate IS NULL OR (company_sub_rate > 0 AND company_sub_rate <= 30)",
    )


def downgrade() -> None:
    """回滚：文本列回填旧字段，删公司端与阶段/特别结构化列。"""
    columns = _columns("bank_policy_versions")
    for name, type_ in (
        ("stage_reward", sa.String(300)),
        ("stage_reward_note", sa.String(200)),
        ("opening_reward", sa.String(300)),
    ):
        if name not in columns:
            op.add_column("bank_policy_versions", sa.Column(name, type_, nullable=True))

    columns = _columns("bank_policy_versions")
    if "stage_note" in columns:
        op.execute(
            sa.text(
                "UPDATE bank_policy_versions SET stage_reward = stage_note, "
                "stage_reward_note = NULL WHERE stage_reward IS NULL"
            )
        )
    if "special_note" in columns:
        op.execute(
            sa.text(
                "UPDATE bank_policy_versions SET opening_reward = special_note "
                "WHERE opening_reward IS NULL"
            )
        )
    for name in (
        "company_pub_rate",
        "company_pri_rate",
        "company_sub_rate",
        "stage_mode",
        "stage_value",
        "stage_note",
        "special_mode",
        "special_value",
        "special_note",
    ):
        if name in _columns("bank_policy_versions"):
            op.drop_column("bank_policy_versions", name)

    for name in ("company_pub_rate", "company_pri_rate", "company_sub_rate"):
        if name in _columns("bank_policy_rate_tiers"):
            op.drop_column("bank_policy_rate_tiers", name)
