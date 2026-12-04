"""合作银行模块：banks / bank_branches / bank_policy_versions / loan_officers。

Revision ID: 20261205_0007
Revises: 20261203_0006
Create Date: 2026-12-05
"""

from collections.abc import Iterator

import sqlalchemy as sa

from alembic import op

revision = "20261205_0007"
down_revision = "20261203_0006"
branch_labels = None
depends_on = None


def _index_names(table_name: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {index["name"] for index in inspector.get_indexes(table_name)}


def _create_indexes(
    table_name: str, statements: Iterator[tuple[str, list[str], bool, str | None]]
) -> None:
    existing = _index_names(table_name)
    for name, columns, unique, where in statements:
        if name in existing:
            continue
        kwargs: dict[str, object] = {"unique": unique}
        if where:
            kwargs["postgresql_where"] = sa.text(where)
        op.create_index(name, table_name, columns, **kwargs)


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    if not inspector.has_table("banks"):
        op.create_table(
            "banks",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=100), nullable=False),
            sa.Column("short_name", sa.String(length=20), nullable=False),
            sa.Column(
                "status", sa.String(length=16), server_default=sa.text("'active'"), nullable=False
            ),
            sa.Column("remark", sa.String(length=500), nullable=True),
            sa.Column("created_by", sa.Integer(), nullable=True),
            sa.Column("updated_by", sa.Integer(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.CheckConstraint("char_length(name) BETWEEN 2 AND 100", name="ck_banks_name_len"),
            sa.CheckConstraint("status IN ('active', 'disabled')", name="ck_banks_status"),
            sa.PrimaryKeyConstraint("id", name="pk_banks"),
            sa.UniqueConstraint("short_name", name="uq_banks_short_name"),
        )

    if not inspector.has_table("bank_branches"):
        op.create_table(
            "bank_branches",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("bank_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=50), nullable=False),
            sa.Column("full_name", sa.String(length=200), nullable=False),
            sa.Column(
                "level", sa.String(length=16), server_default=sa.text("'branch'"), nullable=False
            ),
            sa.Column("city", sa.String(length=20), nullable=False),
            sa.Column("district", sa.String(length=20), nullable=False),
            sa.Column("address", sa.String(length=200), nullable=True),
            sa.Column("phone", sa.String(length=30), nullable=False),
            sa.Column("contact_department", sa.String(length=50), nullable=True),
            sa.Column("contact_name", sa.String(length=20), nullable=True),
            sa.Column(
                "status", sa.String(length=16), server_default=sa.text("'active'"), nullable=False
            ),
            sa.Column("sort_order", sa.Integer(), server_default=sa.text("0"), nullable=False),
            sa.Column("remark", sa.String(length=500), nullable=True),
            sa.Column("created_by", sa.Integer(), nullable=True),
            sa.Column("created_by_name", sa.String(length=20), nullable=True),
            sa.Column("updated_by", sa.Integer(), nullable=True),
            sa.Column("updated_by_name", sa.String(length=20), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.CheckConstraint(
                "level IN ('headquarters', 'branch', 'sub_branch', 'business_dept')",
                name="ck_bank_branches_level",
            ),
            sa.CheckConstraint("status IN ('active', 'disabled')", name="ck_bank_branches_status"),
            sa.PrimaryKeyConstraint("id", name="pk_bank_branches"),
            sa.UniqueConstraint("bank_id", "name", name="uq_bank_branches_bank_name"),
        )

    if not inspector.has_table("bank_policy_versions"):
        op.create_table(
            "bank_policy_versions",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("branch_id", sa.Integer(), nullable=False),
            sa.Column("version_no", sa.Integer(), nullable=False),
            sa.Column("pub_rate", sa.Numeric(precision=6, scale=3), nullable=True),
            sa.Column("pri_rate", sa.Numeric(precision=6, scale=3), nullable=True),
            sa.Column("sub_rate", sa.Numeric(precision=6, scale=3), nullable=True),
            sa.Column("stage_reward", sa.String(length=300), nullable=True),
            sa.Column("stage_reward_note", sa.String(length=200), nullable=True),
            sa.Column("opening_reward", sa.String(length=300), nullable=True),
            sa.Column("effective_from", sa.Date(), nullable=False),
            sa.Column("effective_to", sa.Date(), nullable=True),
            sa.Column("is_current", sa.Boolean(), server_default=sa.text("false"), nullable=False),
            sa.Column("change_note", sa.String(length=500), nullable=True),
            sa.Column("published_by", sa.Integer(), nullable=True),
            sa.Column("published_by_name", sa.String(length=20), nullable=True),
            sa.Column(
                "published_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.CheckConstraint(
                "pub_rate IS NULL OR (pub_rate > 0 AND pub_rate <= 30)",
                name="ck_bank_policy_versions_pub_rate",
            ),
            sa.CheckConstraint(
                "pri_rate IS NULL OR (pri_rate > 0 AND pri_rate <= 30)",
                name="ck_bank_policy_versions_pri_rate",
            ),
            sa.CheckConstraint(
                "sub_rate IS NULL OR (sub_rate > 0 AND sub_rate <= 30)",
                name="ck_bank_policy_versions_sub_rate",
            ),
            sa.CheckConstraint(
                "effective_to IS NULL OR effective_to >= effective_from",
                name="ck_bank_policy_versions_range",
            ),
            sa.PrimaryKeyConstraint("id", name="pk_bank_policy_versions"),
            sa.UniqueConstraint(
                "branch_id", "version_no", name="uq_bank_policy_versions_branch_version"
            ),
        )

    if not inspector.has_table("loan_officers"):
        op.create_table(
            "loan_officers",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("branch_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=20), nullable=False),
            sa.Column("phone", sa.String(length=30), nullable=False),
            sa.Column("other_contact", sa.String(length=50), nullable=True),
            sa.Column(
                "status", sa.String(length=16), server_default=sa.text("'active'"), nullable=False
            ),
            sa.Column("leave_date", sa.Date(), nullable=True),
            sa.Column("remark", sa.String(length=500), nullable=True),
            sa.Column("created_by", sa.Integer(), nullable=True),
            sa.Column("updated_by", sa.Integer(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.CheckConstraint(
                "char_length(name) BETWEEN 2 AND 20", name="ck_loan_officers_name_len"
            ),
            sa.CheckConstraint("status IN ('active', 'left')", name="ck_loan_officers_status"),
            sa.CheckConstraint(
                "(status = 'left' AND leave_date IS NOT NULL) "
                "OR (status = 'active' AND leave_date IS NULL)",
                name="ck_loan_officers_leave_date",
            ),
            sa.PrimaryKeyConstraint("id", name="pk_loan_officers"),
            sa.UniqueConstraint("branch_id", "phone", name="uq_loan_officers_branch_phone"),
        )

    if inspector.has_table("bank_branches"):
        _create_indexes(
            "bank_branches",
            iter(
                [
                    ("ix_bank_branches_bank_id", ["bank_id"], False, None),
                    ("ix_bank_branches_district", ["district"], False, None),
                    ("ix_bank_branches_sort", ["sort_order"], False, None),
                ]
            ),
        )

    if inspector.has_table("bank_policy_versions"):
        _create_indexes(
            "bank_policy_versions",
            iter(
                [
                    ("ix_bank_policy_versions_branch", ["branch_id"], False, None),
                    ("ix_bank_policy_versions_from", ["effective_from"], False, None),
                    (
                        "ix_bank_policy_versions_branch_from",
                        ["branch_id", "effective_from"],
                        False,
                        None,
                    ),
                    (
                        "uq_bank_policy_versions_current",
                        ["branch_id"],
                        True,
                        "is_current",
                    ),
                ]
            ),
        )

    if inspector.has_table("loan_officers"):
        _create_indexes(
            "loan_officers",
            iter(
                [
                    ("ix_loan_officers_branch", ["branch_id"], False, None),
                    ("ix_loan_officers_branch_status", ["branch_id", "status"], False, None),
                ]
            ),
        )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    for table_name in ("loan_officers", "bank_policy_versions", "bank_branches", "banks"):
        if inspector.has_table(table_name):
            op.drop_table(table_name)
