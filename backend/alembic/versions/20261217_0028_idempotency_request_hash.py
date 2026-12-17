"""幂等记录增加请求体指纹 request_hash（049 §10.6/§10.7）。

Revision ID: 20261217_0028
Revises: 20261216_0027
Create Date: 2026-12-17

幂等：ADD COLUMN IF NOT EXISTS / DROP COLUMN IF EXISTS，不重建唯一索引
`uq_idempotency_records_key (token_hash, method, path, idem_key)`，room 口径保持不变。

旧记录处理：历史行的请求体未留痕，无法回填 request_hash，本迁移保留旧行且不回填
（request_hash 为 NULL）；中间件对 NULL 指纹的已完成记录一律 409 `40935`（fail-closed），
既不误回放，也不删除旧记录后让重试重复入账；记录仍按既有 7 天保留期清理。
SQL 硬编码，不拼接标识符。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261217_0028"
down_revision: str | None = "20261216_0027"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE idempotency_records ADD COLUMN IF NOT EXISTS request_hash VARCHAR(64)")


def downgrade() -> None:
    op.execute("ALTER TABLE idempotency_records DROP COLUMN IF EXISTS request_hash")
