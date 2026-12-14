"""小程序订单后端契约（032）：商户账本、个人结算标记。

Revision ID: 20261212_0022
Revises: 20261210_0021
Create Date: 2026-12-12

- order_merchant_ledgers：按单一账（归订单销售人个人，逻辑外键 order_id/owner_id）。
- order_merchant_ledger_payments：支付流水，只增不删改。
- order_merchant_ledger_logs：账本操作记录。
- mortgage_orders.personal_settled_at / personal_settled_by / personal_settled_by_name：
  销售个人结算确认标记（D4），不影响财务订单。

幂等：CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS；
时间列 DateTime(timezone=True)、支付日期 Date、金额 numeric。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261212_0022"
down_revision: str | None = "20261210_0021"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        'ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "personal_settled_at" '
        "TIMESTAMP WITH TIME ZONE"
    )
    op.execute('ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "personal_settled_by" INTEGER')
    op.execute(
        'ALTER TABLE mortgage_orders ADD COLUMN IF NOT EXISTS "personal_settled_by_name" '
        "VARCHAR(20)"
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS order_merchant_ledgers (
            id SERIAL PRIMARY KEY,
            order_id INTEGER NOT NULL,
            owner_id INTEGER NOT NULL,
            points_rate NUMERIC(8, 3) NOT NULL DEFAULT 0,
            stage_enabled BOOLEAN NOT NULL DEFAULT FALSE,
            stage_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
            special_enabled BOOLEAN NOT NULL DEFAULT FALSE,
            special_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
            adjust_direction VARCHAR(10) NOT NULL DEFAULT 'none',
            adjust_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT ck_order_merchant_ledgers_points_rate
                CHECK (points_rate >= 0 AND points_rate <= 1000),
            CONSTRAINT ck_order_merchant_ledgers_stage_amount CHECK (stage_amount >= 0),
            CONSTRAINT ck_order_merchant_ledgers_special_amount CHECK (special_amount >= 0),
            CONSTRAINT ck_order_merchant_ledgers_adjust_direction
                CHECK (adjust_direction IN ('increase', 'decrease', 'none')),
            CONSTRAINT ck_order_merchant_ledgers_adjust_amount CHECK (adjust_amount >= 0)
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_order_merchant_ledgers_order "
        "ON order_merchant_ledgers (order_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_order_merchant_ledgers_owner "
        "ON order_merchant_ledgers (owner_id)"
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS order_merchant_ledger_payments (
            id SERIAL PRIMARY KEY,
            ledger_id INTEGER NOT NULL,
            pay_date DATE NOT NULL,
            amount NUMERIC(14, 2) NOT NULL,
            created_by INTEGER,
            created_by_name VARCHAR(20),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT ck_order_merchant_ledger_payments_amount CHECK (amount > 0)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_order_merchant_ledger_payments_ledger "
        "ON order_merchant_ledger_payments (ledger_id)"
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS order_merchant_ledger_logs (
            id SERIAL PRIMARY KEY,
            ledger_id INTEGER NOT NULL,
            actor_id INTEGER,
            actor_name VARCHAR(20),
            action VARCHAR(32) NOT NULL,
            detail VARCHAR(500),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT ck_order_merchant_ledger_logs_action
                CHECK (action IN ('新建报单时填写', '确认时填商户政策', '修改商户政策', '添加支付'))
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_order_merchant_ledger_logs_ledger "
        "ON order_merchant_ledger_logs (ledger_id)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS order_merchant_ledger_logs")
    op.execute("DROP TABLE IF EXISTS order_merchant_ledger_payments")
    op.execute("DROP TABLE IF EXISTS order_merchant_ledgers")
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "personal_settled_by_name"')
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "personal_settled_by"')
    op.execute('ALTER TABLE mortgage_orders DROP COLUMN IF EXISTS "personal_settled_at"')
