"""组合贷拆分商贷与公积金金额（020）。

Revision ID: 20261207_0018
Revises: 20261207_0017
Create Date: 2026-12-07
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261207_0018"
down_revision: str | None = "20261207_0017"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "
        '"commercial_loan_amount" NUMERIC(14, 2)'
    )
    op.execute(
        'ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "fund_loan_amount" NUMERIC(14, 2)'
    )
    op.execute(
        "ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "
        '"approval_commercial_amount" NUMERIC(14, 2)'
    )
    op.execute(
        'ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "approval_fund_amount" NUMERIC(14, 2)'
    )
    op.execute(
        "ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "
        '"disbursement_commercial_amount" NUMERIC(14, 2)'
    )
    op.execute(
        "ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "
        '"disbursement_fund_amount" NUMERIC(14, 2)'
    )


def downgrade() -> None:
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "commercial_loan_amount"')
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "fund_loan_amount"')
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "approval_commercial_amount"')
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "approval_fund_amount"')
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "disbursement_commercial_amount"')
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "disbursement_fund_amount"')
