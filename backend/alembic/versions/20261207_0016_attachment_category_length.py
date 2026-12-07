"""资料分类列加宽（017）：容纳入库/放款阶段长分类键。

Revision ID: 20261207_0016
Revises: 20261207_0015
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261207_0016"
down_revision: str | None = "20261207_0015"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None

TABLE = "order_attachments"
COLUMN = "category"
WIDTH = 32


def upgrade() -> None:
    """把 category 从 varchar(16) 扩到 varchar(32)，避免长分类键插入 500。"""
    op.alter_column(
        TABLE,
        COLUMN,
        existing_type=sa.String(length=16),
        type_=sa.String(length=WIDTH),
        existing_nullable=False,
    )


def downgrade() -> None:
    """长分类归入 other 后再缩回 varchar(16)。"""
    op.execute(sa.text(f"UPDATE {TABLE} SET {COLUMN} = 'other' WHERE char_length({COLUMN}) > 16"))
    op.alter_column(
        TABLE,
        COLUMN,
        existing_type=sa.String(length=WIDTH),
        type_=sa.String(length=16),
        existing_nullable=False,
    )
