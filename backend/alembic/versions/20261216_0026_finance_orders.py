"""财务订单模块（049）：扩展 finance_orders 4 列并新增收付款/结算/提醒配置表。

Revision ID: 20261216_0026
Revises: 20261216_0025
Create Date: 2026-12-16

幂等：ADD COLUMN IF NOT EXISTS / CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS；
重复执行不报错、不改写既有业务数据。advance_subsidy 默认 false 仅由列默认值生效。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261216_0026"
down_revision: str | None = "20261216_0025"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE finance_orders
            ADD COLUMN IF NOT EXISTS advance_subsidy BOOLEAN NOT NULL DEFAULT false,
            ADD COLUMN IF NOT EXISTS advance_subsidy_updated_at TIMESTAMP WITH TIME ZONE,
            ADD COLUMN IF NOT EXISTS advance_subsidy_updated_by INTEGER,
            ADD COLUMN IF NOT EXISTS advance_subsidy_updated_by_name VARCHAR(20)
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_orders_advance_subsidy "
        "ON finance_orders (advance_subsidy)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS finance_receipts (
            id SERIAL PRIMARY KEY,
            receipt_no VARCHAR(32) NOT NULL,
            finance_order_id INTEGER NOT NULL,
            amount NUMERIC(14, 2) NOT NULL,
            received_date DATE NOT NULL,
            remark VARCHAR(200),
            voucher_storage VARCHAR(8),
            voucher_key VARCHAR(255),
            voucher_name VARCHAR(120),
            operator_id INTEGER,
            operator_name VARCHAR(20),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT uq_finance_receipts_receipt_no UNIQUE (receipt_no),
            CONSTRAINT ck_finance_receipts_amount_positive CHECK (amount > 0)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_receipts_order "
        "ON finance_receipts (finance_order_id)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS finance_receivable_settlements (
            id SERIAL PRIMARY KEY,
            finance_order_id INTEGER NOT NULL,
            item_key VARCHAR(32) NOT NULL,
            item_name VARCHAR(32) NOT NULL,
            amount NUMERIC(14, 2) NOT NULL,
            receipt_id INTEGER NOT NULL,
            settled_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT uq_finance_receivable_settlements_item
                UNIQUE (finance_order_id, item_key),
            CONSTRAINT ck_finance_receivable_settlements_amount_positive CHECK (amount > 0)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_receivable_settlements_order "
        "ON finance_receivable_settlements (finance_order_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_receivable_settlements_receipt "
        "ON finance_receivable_settlements (receipt_id)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS finance_payments (
            id SERIAL PRIMARY KEY,
            payment_no VARCHAR(32) NOT NULL,
            finance_order_id INTEGER NOT NULL,
            amount NUMERIC(14, 2) NOT NULL,
            paid_date DATE NOT NULL,
            remark VARCHAR(200),
            voucher_storage VARCHAR(8),
            voucher_key VARCHAR(255),
            voucher_name VARCHAR(120),
            operator_id INTEGER,
            operator_name VARCHAR(20),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT uq_finance_payments_payment_no UNIQUE (payment_no),
            CONSTRAINT ck_finance_payments_amount_positive CHECK (amount > 0)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_payments_order "
        "ON finance_payments (finance_order_id)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS finance_settings (
            id SMALLINT PRIMARY KEY DEFAULT 1,
            employee_non_advance_days INTEGER NOT NULL DEFAULT 60,
            employee_advance_days INTEGER NOT NULL DEFAULT 90,
            advance_subsidy_rate NUMERIC(6, 3) NOT NULL DEFAULT 0.300,
            updated_by_id INTEGER,
            updated_by_name VARCHAR(20),
            updated_at TIMESTAMP WITH TIME ZONE,
            CONSTRAINT ck_finance_settings_non_advance_days_range
                CHECK (employee_non_advance_days BETWEEN 1 AND 180),
            CONSTRAINT ck_finance_settings_advance_days_range
                CHECK (employee_advance_days BETWEEN 1 AND 180),
            CONSTRAINT ck_finance_settings_advance_rate_range
                CHECK (advance_subsidy_rate > 0 AND advance_subsidy_rate <= 30)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS finance_branch_reminder_settings (
            branch_id INTEGER PRIMARY KEY,
            days INTEGER NOT NULL,
            updated_by_id INTEGER,
            updated_by_name VARCHAR(20),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT ck_finance_branch_reminder_settings_days_range
                CHECK (days BETWEEN 1 AND 180)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS finance_branch_reminder_settings")
    op.execute("DROP TABLE IF EXISTS finance_settings")
    op.execute("DROP INDEX IF EXISTS ix_finance_payments_order")
    op.execute("DROP TABLE IF EXISTS finance_payments")
    op.execute("DROP INDEX IF EXISTS ix_finance_receivable_settlements_receipt")
    op.execute("DROP INDEX IF EXISTS ix_finance_receivable_settlements_order")
    op.execute("DROP TABLE IF EXISTS finance_receivable_settlements")
    op.execute("DROP INDEX IF EXISTS ix_finance_receipts_order")
    op.execute("DROP TABLE IF EXISTS finance_receipts")
    op.execute("DROP INDEX IF EXISTS ix_finance_orders_advance_subsidy")
    op.execute(
        """
        ALTER TABLE finance_orders
            DROP COLUMN IF EXISTS advance_subsidy_updated_by_name,
            DROP COLUMN IF EXISTS advance_subsidy_updated_by,
            DROP COLUMN IF EXISTS advance_subsidy_updated_at,
            DROP COLUMN IF EXISTS advance_subsidy
        """
    )
