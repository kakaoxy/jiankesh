"""修正成本负数约束名（020）：0017 未命中模型生成的约束名。

Revision ID: 20261208_0019
Revises: 20261207_0018
Create Date: 2026-12-08

0017 只删除了历史迁移里的 "cost_amount"/"cost_rule"/"other_cost"，但实际库中
模型生成的约束名为 ck_mortgage_orders_cost_amount 与 ck_finance_orders_other_cost。
结果是负数成本在提交时触发 IntegrityError，被签单确认误报为“订单编号冲突”。
本迁移按真实约束名删除非负约束；成本“有支出不得为 0”仍由 cost_rule 保证。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261208_0019"
down_revision: str | None = "20261207_0018"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    """允许签单成本与财务其他成本为负数。"""
    op.execute(
        'ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "ck_mortgage_orders_cost_amount"'
    )
    op.execute('ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "cost_amount"')
    op.execute(
        'ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "ck_mortgage_orders_cost_rule"'
    )
    op.execute('ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "cost_rule"')
    op.execute(
        'ALTER TABLE mortgage_orders ADD CONSTRAINT "cost_rule" '
        "CHECK ((has_cost AND cost_amount <> 0) OR (NOT has_cost AND cost_amount = 0))"
    )
    op.execute(
        'ALTER TABLE finance_orders DROP CONSTRAINT IF EXISTS "ck_finance_orders_other_cost"'
    )
    op.execute('ALTER TABLE finance_orders DROP CONSTRAINT IF EXISTS "other_cost"')


def downgrade() -> None:
    """恢复非负约束；负数成本数据需先清理。"""
    op.execute(
        'ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "ck_mortgage_orders_cost_amount"'
    )
    op.execute(
        'ALTER TABLE mortgage_orders ADD CONSTRAINT "ck_mortgage_orders_cost_amount" '
        "CHECK (cost_amount >= 0)"
    )
    op.execute('ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "cost_rule"')
    op.execute(
        'ALTER TABLE mortgage_orders DROP CONSTRAINT IF EXISTS "ck_mortgage_orders_cost_rule"'
    )
    op.execute(
        'ALTER TABLE mortgage_orders ADD CONSTRAINT "ck_mortgage_orders_cost_rule" '
        "CHECK (has_cost AND cost_amount > 0 OR NOT has_cost AND cost_amount = 0)"
    )
    op.execute(
        'ALTER TABLE finance_orders DROP CONSTRAINT IF EXISTS "ck_finance_orders_other_cost"'
    )
    op.execute(
        'ALTER TABLE finance_orders ADD CONSTRAINT "ck_finance_orders_other_cost" '
        "CHECK (other_cost >= 0)"
    )
