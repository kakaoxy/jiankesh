"""回款导入（053/054）：新增导入批次/明细表，回款增加可空导入来源关联。

Revision ID: 20261218_0029
Revises: 20261217_0028
Create Date: 2026-12-18

幂等：CREATE TABLE/INDEX IF NOT EXISTS；ADD COLUMN IF NOT EXISTS；
唯一约束/索引用 IF NOT EXISTS（迁移重复执行不报错、不改写既有回款数据）。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261218_0029"
down_revision: str | None = "20261217_0028"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS finance_import_batches (
            id SERIAL PRIMARY KEY,
            batch_no VARCHAR(32) NOT NULL,
            caliber VARCHAR(20) NOT NULL,
            file_name VARCHAR(120) NOT NULL,
            file_size INTEGER NOT NULL,
            file_sha256 VARCHAR(64) NOT NULL,
            original_storage VARCHAR(8) NOT NULL,
            original_key VARCHAR(255) NOT NULL,
            uploaded_by_id INTEGER,
            uploaded_by_name VARCHAR(20),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            parse_status VARCHAR(16) NOT NULL DEFAULT 'pending',
            parse_attempt INTEGER NOT NULL DEFAULT 0,
            parse_started_at TIMESTAMP WITH TIME ZONE,
            parse_finished_at TIMESTAMP WITH TIME ZONE,
            parse_error TEXT,
            closed_at TIMESTAMP WITH TIME ZONE,
            closed_by_id INTEGER,
            closed_by_name VARCHAR(20),
            voucher_storage VARCHAR(8),
            voucher_key VARCHAR(255),
            voucher_name VARCHAR(120),
            voucher_uploaded_at TIMESTAMP WITH TIME ZONE,
            voucher_uploaded_by_id INTEGER,
            voucher_uploaded_by_name VARCHAR(20),
            CONSTRAINT uq_finance_import_batches_batch_no UNIQUE (batch_no),
            CONSTRAINT ck_finance_import_batches_caliber CHECK (
                caliber IN ('company_pub', 'company_pri', 'company_sub', 'stage', 'special')
            ),
            CONSTRAINT ck_finance_import_batches_parse_status CHECK (
                parse_status IN ('pending', 'parsing', 'parsed', 'failed')
            ),
            CONSTRAINT ck_finance_import_batches_file_size_positive CHECK (file_size > 0)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_import_batches_parse_status "
        "ON finance_import_batches (parse_status)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_import_batches_caliber "
        "ON finance_import_batches (caliber)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS finance_import_rows (
            id SERIAL PRIMARY KEY,
            batch_id INTEGER NOT NULL,
            row_no INTEGER NOT NULL,
            raw_client_name TEXT,
            raw_loan_amount TEXT,
            raw_settlement_amount TEXT,
            raw_branch_name TEXT,
            raw_received_date TEXT,
            client_name VARCHAR(50),
            loan_amount NUMERIC(14, 2),
            settlement_amount NUMERIC(14, 2),
            branch_name VARCHAR(200),
            received_date DATE,
            data_issue_code VARCHAR(32),
            data_issue_message VARCHAR(255),
            finance_order_id INTEGER,
            match_method VARCHAR(8),
            match_issue_code VARCHAR(32),
            candidate_order_ids JSONB,
            duplicate_flag BOOLEAN NOT NULL DEFAULT false,
            manual_reason VARCHAR(200),
            matched_by_id INTEGER,
            matched_by_name VARCHAR(20),
            matched_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT uq_finance_import_rows_batch_row UNIQUE (batch_id, row_no),
            CONSTRAINT ck_finance_import_rows_match_method CHECK (
                match_method IS NULL OR match_method IN ('auto', 'manual')
            ),
            CONSTRAINT ck_finance_import_rows_row_no_positive CHECK (row_no > 0)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_import_rows_batch_id "
        "ON finance_import_rows (batch_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_import_rows_finance_order_id "
        "ON finance_import_rows (finance_order_id)"
    )
    op.execute(
        """
        ALTER TABLE finance_receipts
            ADD COLUMN IF NOT EXISTS import_batch_id INTEGER,
            ADD COLUMN IF NOT EXISTS import_row_id INTEGER
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_finance_receipts_import_batch_id "
        "ON finance_receipts (import_batch_id)"
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_receipts_import_row "
        "ON finance_receipts (import_row_id)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_finance_receipts_import_row")
    op.execute("DROP INDEX IF EXISTS ix_finance_receipts_import_batch_id")
    op.execute(
        """
        ALTER TABLE finance_receipts
            DROP COLUMN IF EXISTS import_row_id,
            DROP COLUMN IF EXISTS import_batch_id
        """
    )
    op.execute("DROP INDEX IF EXISTS ix_finance_import_rows_finance_order_id")
    op.execute("DROP INDEX IF EXISTS ix_finance_import_rows_batch_id")
    op.execute("DROP TABLE IF EXISTS finance_import_rows")
    op.execute("DROP INDEX IF EXISTS ix_finance_import_batches_caliber")
    op.execute("DROP INDEX IF EXISTS ix_finance_import_batches_parse_status")
    op.execute("DROP TABLE IF EXISTS finance_import_batches")
