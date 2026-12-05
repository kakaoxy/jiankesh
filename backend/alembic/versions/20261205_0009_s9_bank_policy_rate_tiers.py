"""银行政策返点档位：bank_policy_rate_tiers（spec 002 §5.4.1）。

Revision ID: 20261205_0009
Revises: 20261205_0008
Create Date: 2026-12-05
"""

import sqlalchemy as sa

from alembic import op

revision = "20261205_0009"
down_revision = "20261205_0008"
branch_labels = None
depends_on = None


def _index_names(table_name: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {index["name"] for index in inspector.get_indexes(table_name)}


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("bank_policy_rate_tiers"):
        op.create_table(
            "bank_policy_rate_tiers",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("policy_version_id", sa.Integer(), nullable=False),
            sa.Column("min_amount", sa.Numeric(precision=14, scale=2), nullable=False),
            sa.Column("pub_rate", sa.Numeric(precision=6, scale=3), nullable=True),
            sa.Column("pri_rate", sa.Numeric(precision=6, scale=3), nullable=True),
            sa.Column("sub_rate", sa.Numeric(precision=6, scale=3), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.CheckConstraint(
                "min_amount >= 0",
                name="ck_bank_policy_rate_tiers_min_amount",
            ),
            sa.CheckConstraint(
                "pub_rate IS NULL OR (pub_rate > 0 AND pub_rate <= 30)",
                name="ck_bank_policy_rate_tiers_pub_rate",
            ),
            sa.CheckConstraint(
                "pri_rate IS NULL OR (pri_rate > 0 AND pri_rate <= 30)",
                name="ck_bank_policy_rate_tiers_pri_rate",
            ),
            sa.CheckConstraint(
                "sub_rate IS NULL OR (sub_rate > 0 AND sub_rate <= 30)",
                name="ck_bank_policy_rate_tiers_sub_rate",
            ),
            sa.PrimaryKeyConstraint("id", name="pk_bank_policy_rate_tiers"),
            sa.UniqueConstraint(
                "policy_version_id",
                "min_amount",
                name="uq_bank_policy_rate_tiers_amount",
            ),
        )

    if "ix_bank_policy_rate_tiers_version" not in _index_names("bank_policy_rate_tiers"):
        op.create_index(
            "ix_bank_policy_rate_tiers_version",
            "bank_policy_rate_tiers",
            ["policy_version_id"],
        )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("bank_policy_rate_tiers"):
        op.drop_table("bank_policy_rate_tiers")
