"""成本金额支持负数（020）：允许有支出时录入负数补贴/冲减。

Revision ID: 20261207_0017
Revises: 20261207_0016
Create Date: 2026-12-07
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261207_0017"
down_revision: str | None = "20261207_0016"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    """放开订单与财务订单的成本非负约束，保留“有支出不能为 0”的规则。"""
    op.execute('ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "cost_amount"')
    op.execute('ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "cost_rule"')
    op.execute(
        'ALTER TABLE mortgage_orders ADD CONSTRAINT "cost_rule" '
        "CHECK ((has_cost AND cost_amount <> 0) OR (NOT has_cost AND cost_amount = 0))"
    )
    op.execute('ALTER TABLE finance_orders DROP CONSTRAINT IF EXISTS "other_cost"')


def downgrade() -> None:
    """恢复非负约束；负数成本将无法回滚，需先清理数据。"""
    op.execute('ALTER TABLE finance_orders ADD CONSTRAINT "other_cost" CHECK (other_cost >= 0)')
    op.execute('ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "cost_rule"')
    op.execute(
        'ALTER TABLE mortgage_orders ADD CONSTRAINT "cost_rule" '
        "CHECK ((has_cost AND cost_amount > 0) OR (NOT has_cost AND cost_amount = 0))"
    )
    op.execute('ALTER TABLE mortgage_orders ADD CONSTRAINT "cost_amount" CHECK (cost_amount >= 0)')
