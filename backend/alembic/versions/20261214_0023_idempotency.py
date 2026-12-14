"""写请求幂等记录（032 §4.9）。

Revision ID: 20261214_0023
Revises: 20261212_0022
Create Date: 2026-12-14

幂等：CREATE TABLE/INDEX IF NOT EXISTS；时间列 DateTime(timezone=True)、响应体 JSONB。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261214_0023"
down_revision: str | None = "20261212_0022"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS idempotency_records (
            id SERIAL PRIMARY KEY,
            token_hash VARCHAR(64) NOT NULL,
            method VARCHAR(10) NOT NULL,
            path VARCHAR(255) NOT NULL,
            idem_key VARCHAR(128) NOT NULL,
            status_code INTEGER,
            response_body JSONB,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_idempotency_records_key "
        "ON idempotency_records (token_hash, method, path, idem_key)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_idempotency_records_created "
        "ON idempotency_records (created_at)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS idempotency_records")
