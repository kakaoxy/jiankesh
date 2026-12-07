"""订单资料按阶段归档（017）：新增 attachment_stage 并扩充 category 取值。

Revision ID: 20261207_0015
Revises: 20261207_0014
Create Date: 2026-12-07

幂等：列/CHECK 存在则跳过；历史附件阶段默认 unknown，保留原有分类。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261207_0015"
down_revision: str | None = "20261207_0014"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None

TABLE = "order_attachments"

CATEGORY_VALUES = (
    "id_card",
    "property",
    "property_survey",
    "credit",
    "social_security",
    "other",
    "contract",
    "income_proof",
    "mortgage_application",
    "loan_contract",
    "receipt",
    "new_property",
    "mortgage_certificate",
)
OLD_CATEGORY_VALUES = ("id_card", "property", "credit", "other")
STAGE_VALUES = ("dispatch", "sign", "approval", "disbursed", "done", "unknown")


def _columns(table_name: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns(table_name)}


def _check_constraints(table_name: str) -> dict[str, str | None]:
    inspector = sa.inspect(op.get_bind())
    return {
        constraint["name"]: constraint.get("sqltext")
        for constraint in inspector.get_check_constraints(table_name)
        if constraint["name"]
    }


def _category_check_names(checks: dict[str, str | None]) -> set[str]:
    """兼容显式命名与自动命名：找出所有约束 category 的 CHECK。"""
    return {
        name
        for name, sqltext in checks.items()
        if name == "category"
        or name.endswith("_category")
        or (sqltext is not None and "category" in sqltext)
    }


def _drop_checks(names: set[str]) -> None:
    for name in sorted(names):
        op.drop_constraint(op.f(name), TABLE, type_="check")


def upgrade() -> None:
    """加阶段列，并把分类 CHECK 扩到四阶段全部资料类型。"""
    checks = _check_constraints(TABLE)
    if "attachment_stage" not in _columns(TABLE):
        op.add_column(
            TABLE,
            sa.Column(
                "attachment_stage",
                sa.String(length=16),
                nullable=False,
                server_default=sa.text("'unknown'"),
            ),
        )
    if "attachment_stage" not in checks:
        op.create_check_constraint(
            "attachment_stage",
            TABLE,
            "attachment_stage IN ('dispatch', 'sign', 'approval', 'disbursed', 'done', 'unknown')",
        )

    _drop_checks(_category_check_names(checks))
    categories = ", ".join(f"'{value}'" for value in CATEGORY_VALUES)
    op.create_check_constraint("category", TABLE, f"category IN ({categories})")


def downgrade() -> None:
    """恢复旧分类集合；新分类归入 other，再移除阶段列。"""
    checks = _check_constraints(TABLE)
    _drop_checks(_category_check_names(checks))
    old_categories = ", ".join(f"'{value}'" for value in OLD_CATEGORY_VALUES)
    op.execute(
        sa.text(f"UPDATE {TABLE} SET category = 'other' WHERE category NOT IN ({old_categories})")
    )
    op.create_check_constraint("category", TABLE, f"category IN ({old_categories})")

    if "attachment_stage" in checks:
        op.drop_constraint("attachment_stage", TABLE, type_="check")
    if "attachment_stage" in _columns(TABLE):
        op.drop_column(TABLE, "attachment_stage")
