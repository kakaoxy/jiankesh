"""签单确认新增物业地址（029）：mortgage_orders.property_address。

Revision ID: 20261210_0021
Revises: 20261208_0020
Create Date: 2026-12-10

物业地址为按揭房屋所在地址，签单确认必填（2–200 字），与签单地址区分。
列保持可空以兼容历史已签单订单；不回填、不加索引。幂等：ADD/DROP IF EXISTS。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261210_0021"
down_revision: str | None = "20261208_0020"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        'ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "property_address" VARCHAR(200)'
    )


def downgrade() -> None:
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "property_address"')
