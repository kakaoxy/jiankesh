"""小程序微信快捷登录绑定。

Revision ID: 20261222_0032
Revises: 20261219_0031
Create Date: 2026-12-22

幂等：CREATE TABLE / INDEX IF NOT EXISTS；不修改既有表、不回填。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261222_0032"
down_revision: str | None = "20261219_0031"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS miniapp_wechat_bindings (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL UNIQUE,
            openid VARCHAR(64) NOT NULL UNIQUE,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS miniapp_wechat_bindings")
