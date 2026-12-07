"""订单附件对象存储切换（016）：新增 attachment_storage 并约束取值。

Revision ID: 20261207_0014
Revises: 20261206_0013
Create Date: 2026-12-07

幂等：列/CHECK 存在则跳过。历史行默认 local，生产新附件写 oss。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261207_0014"
down_revision: str | None = "20261206_0013"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def _columns(table_name: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {column["name"] for column in inspector.get_columns(table_name)}


def _check_names(table_name: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {
        constraint["name"]
        for constraint in inspector.get_check_constraints(table_name)
        if constraint["name"]
    }


def upgrade() -> None:
    """加附件存储类型列，历史行默认本地存储。"""
    if "attachment_storage" not in _columns("order_attachments"):
        op.add_column(
            "order_attachments",
            sa.Column(
                "attachment_storage",
                sa.String(length=16),
                nullable=False,
                server_default=sa.text("'local'"),
            ),
        )
    if "attachment_storage" not in _check_names("order_attachments"):
        op.create_check_constraint(
            "attachment_storage",
            "order_attachments",
            "attachment_storage IN ('local', 'oss')",
        )


def downgrade() -> None:
    """移除附件存储类型列。"""
    if "attachment_storage" in _check_names("order_attachments"):
        op.drop_constraint("attachment_storage", "order_attachments", type_="check")
    if "attachment_storage" in _columns("order_attachments"):
        op.drop_column("order_attachments", "attachment_storage")
