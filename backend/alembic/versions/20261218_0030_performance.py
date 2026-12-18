"""绩效佣金域：规则版本、管理人、台账、批次、实发、待扣与订单归属快照。

Revision ID: 20261218_0030
Revises: 20261218_0029
Create Date: 2026-12-18

幂等：CREATE TABLE / INDEX IF NOT EXISTS；不修改既有表、不回填历史。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261218_0030"
down_revision: str | None = "20261218_0029"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_rule_versions (
            id SERIAL PRIMARY KEY,
            version_label VARCHAR(20) NOT NULL,
            effective_month DATE NOT NULL,
            sales_tiers JSONB NOT NULL,
            follower_threshold_amount NUMERIC(14, 2) NOT NULL,
            follower_fixed_amount NUMERIC(14, 2) NOT NULL,
            follower_over_rate NUMERIC(6, 3) NOT NULL,
            receptionist_amount NUMERIC(14, 2) NOT NULL,
            manager_rate NUMERIC(6, 3) NOT NULL,
            created_by_id INTEGER,
            created_by_name VARCHAR(20),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            updated_by_id INTEGER,
            updated_by_name VARCHAR(20),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT uq_performance_rule_versions_version UNIQUE (version_label),
            CONSTRAINT uq_performance_rule_versions_month UNIQUE (effective_month),
            CONSTRAINT ck_performance_rule_follower_threshold CHECK (follower_threshold_amount > 0),
            CONSTRAINT ck_performance_rule_follower_fixed CHECK (follower_fixed_amount >= 0),
            CONSTRAINT ck_performance_rule_follower_rate CHECK (follower_over_rate >= 0),
            CONSTRAINT ck_performance_rule_receptionist CHECK (receptionist_amount >= 0),
            CONSTRAINT ck_performance_rule_manager_rate CHECK (manager_rate >= 0)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_performance_rule_versions_effective_month "
        "ON performance_rule_versions (effective_month)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_manager_assignments (
            month DATE PRIMARY KEY,
            manager_user_id INTEGER NOT NULL,
            manager_name VARCHAR(20) NOT NULL,
            assigned_by_id INTEGER,
            assigned_by_name VARCHAR(20),
            assigned_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_batches (
            id SERIAL PRIMARY KEY,
            batch_no VARCHAR(32) NOT NULL,
            kind VARCHAR(8) NOT NULL,
            settled_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            operator_id INTEGER,
            operator_name VARCHAR(20),
            months JSONB NOT NULL,
            reason VARCHAR(255),
            request_key VARCHAR(64),
            request_hash VARCHAR(64),
            CONSTRAINT uq_performance_batches_no UNIQUE (batch_no),
            CONSTRAINT uq_performance_batches_request_key UNIQUE (request_key),
            CONSTRAINT ck_performance_batches_kind CHECK (kind IN ('auto', 'settle'))
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_performance_batches_settled_at "
        "ON performance_batches (settled_at)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_ledger_entries (
            id SERIAL PRIMARY KEY,
            batch_id INTEGER NOT NULL,
            entry_key VARCHAR(64) NOT NULL,
            order_id INTEGER NOT NULL,
            sign_month DATE NOT NULL,
            person_id INTEGER NOT NULL,
            person_name VARCHAR(20) NOT NULL,
            role VARCHAR(16) NOT NULL,
            kind VARCHAR(8) NOT NULL,
            delta_amount NUMERIC(14, 2) NOT NULL,
            rate_label VARCHAR(40),
            original_rate_label VARCHAR(40),
            note VARCHAR(255),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT uq_performance_ledger_batch_entry UNIQUE (batch_id, entry_key),
            CONSTRAINT ck_performance_ledger_delta_nonzero CHECK (delta_amount <> 0),
            CONSTRAINT ck_performance_ledger_kind CHECK (kind IN ('new', 'adjust')),
            CONSTRAINT ck_performance_ledger_role CHECK (
                role IN ('sales', 'follower', 'receptionist', 'manager')
            ),
            CONSTRAINT ck_performance_ledger_new_positive CHECK (
                (kind = 'new' AND delta_amount > 0) OR kind = 'adjust'
            )
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_performance_ledger_entry_key "
        "ON performance_ledger_entries (entry_key)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_performance_ledger_order_id "
        "ON performance_ledger_entries (order_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_performance_ledger_person_month "
        "ON performance_ledger_entries (person_id, sign_month)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_performance_ledger_sign_month "
        "ON performance_ledger_entries (sign_month)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_payouts (
            id SERIAL PRIMARY KEY,
            batch_id INTEGER NOT NULL,
            person_id INTEGER NOT NULL,
            person_name VARCHAR(20) NOT NULL,
            delta_amount NUMERIC(14, 2) NOT NULL,
            debt_before_amount NUMERIC(14, 2) NOT NULL,
            withheld_amount NUMERIC(14, 2) NOT NULL,
            paid_amount NUMERIC(14, 2) NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT uq_performance_payout_batch_person UNIQUE (batch_id, person_id),
            CONSTRAINT ck_performance_payout_amounts CHECK (
                delta_amount >= 0 AND debt_before_amount >= 0 AND withheld_amount >= 0
                AND paid_amount >= 0 AND withheld_amount <= debt_before_amount
                AND withheld_amount <= delta_amount
            )
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_accounts (
            person_id INTEGER PRIMARY KEY,
            outstanding_debt_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT ck_performance_account_debt CHECK (outstanding_debt_amount >= 0)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS performance_order_locks (
            order_id INTEGER PRIMARY KEY,
            locked_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            primary_sales_id INTEGER,
            primary_sales_name VARCHAR(20),
            secondary_sales_id INTEGER,
            secondary_sales_name VARCHAR(20),
            secondary_share_bp INTEGER NOT NULL DEFAULT 0,
            follower_id INTEGER,
            follower_name VARCHAR(20),
            receiver_id INTEGER,
            receiver_name VARCHAR(20)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS performance_order_locks")
    op.execute("DROP TABLE IF EXISTS performance_accounts")
    op.execute("DROP TABLE IF EXISTS performance_payouts")
    op.execute("DROP INDEX IF EXISTS ix_performance_ledger_sign_month")
    op.execute("DROP INDEX IF EXISTS ix_performance_ledger_person_month")
    op.execute("DROP INDEX IF EXISTS ix_performance_ledger_order_id")
    op.execute("DROP INDEX IF EXISTS ix_performance_ledger_entry_key")
    op.execute("DROP TABLE IF EXISTS performance_ledger_entries")
    op.execute("DROP INDEX IF EXISTS ix_performance_batches_settled_at")
    op.execute("DROP TABLE IF EXISTS performance_batches")
    op.execute("DROP TABLE IF EXISTS performance_manager_assignments")
    op.execute("DROP INDEX IF EXISTS ix_performance_rule_versions_effective_month")
    op.execute("DROP TABLE IF EXISTS performance_rule_versions")
