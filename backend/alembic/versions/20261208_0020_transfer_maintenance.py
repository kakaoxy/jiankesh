"""过户资料维护（026）：新建维护表并扩充附件分类。

Revision ID: 20261208_0020
Revises: 20261208_0019
Create Date: 2026-12-08

幂等：表、唯一索引与分类 CHECK 均按存在性处理，可重复执行。
维护行三组日期与各组维护人/时间；组状态由「日期 + 附件」派生，不落库。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261208_0020"
down_revision: str | None = "20261208_0019"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None

TABLE = "order_transfer_maintenance"
ATTACHMENT_TABLE = "order_attachments"

# 026 新增撤押产调分类；其余为既有分类（0015/0016 口径）。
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
    "release_property_survey",
)
OLD_CATEGORY_VALUES = tuple(
    value for value in CATEGORY_VALUES if value != "release_property_survey"
)


def _table_exists(table_name: str) -> bool:
    inspector = sa.inspect(op.get_bind())
    return table_name in inspector.get_table_names()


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


def _replace_category_check(values: tuple[str, ...]) -> None:
    checks = _check_constraints(ATTACHMENT_TABLE)
    for name in sorted(_category_check_names(checks)):
        op.drop_constraint(op.f(name), ATTACHMENT_TABLE, type_="check")
    categories = ", ".join(f"'{value}'" for value in values)
    op.create_check_constraint("category", ATTACHMENT_TABLE, f"category IN ({categories})")


def upgrade() -> None:
    """建维护表（order_id 唯一）并把附件分类扩到 14 类。"""
    op.execute(
        "CREATE TABLE IF NOT EXISTS order_transfer_maintenance ("
        "id BIGSERIAL PRIMARY KEY, "
        "order_id BIGINT NOT NULL, "
        "transfer_date DATE, "
        "cert_date DATE, "
        "release_date DATE, "
        "transfer_saved_at TIMESTAMPTZ, "
        "cert_saved_at TIMESTAMPTZ, "
        "release_saved_at TIMESTAMPTZ, "
        "transfer_saved_by_id INTEGER, "
        "cert_saved_by_id INTEGER, "
        "release_saved_by_id INTEGER, "
        "transfer_saved_by_name VARCHAR(64), "
        "cert_saved_by_name VARCHAR(64), "
        "release_saved_by_name VARCHAR(64), "
        "created_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
        "updated_at TIMESTAMPTZ NOT NULL DEFAULT now()"
        ")"
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_order_transfer_maintenance_order_id "
        "ON order_transfer_maintenance (order_id)"
    )
    _replace_category_check(CATEGORY_VALUES)


def downgrade() -> None:
    """恢复 13 类分类并把撤押产调归入 other，再删除维护表。"""
    if _table_exists(ATTACHMENT_TABLE):
        op.execute(
            sa.text(
                "UPDATE order_attachments SET category = 'other' "
                "WHERE category = 'release_property_survey'"
            )
        )
        _replace_category_check(OLD_CATEGORY_VALUES)
    op.execute("DROP INDEX IF EXISTS uq_order_transfer_maintenance_order_id")
    op.execute("DROP TABLE IF EXISTS order_transfer_maintenance")
