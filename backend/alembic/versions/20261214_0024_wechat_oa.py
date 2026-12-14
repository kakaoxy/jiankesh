"""服务号微信通知（042）：员工绑定 + 下发 outbox。

Revision ID: 20261214_0024
Revises: 20261214_0023
Create Date: 2026-12-14

幂等：CREATE TABLE/INDEX IF NOT EXISTS；时间列 DateTime(timezone=True)、模板内容 JSONB。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261214_0024"
down_revision: str | None = "20261214_0023"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS user_wechat_binding (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL UNIQUE,
            openid VARCHAR(64) NOT NULL UNIQUE,
            unionid VARCHAR(64),
            subscribe_status VARCHAR(16) NOT NULL DEFAULT 'unknown',
            subscribe_checked_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS wechat_notification (
            id SERIAL PRIMARY KEY,
            kind VARCHAR(32) NOT NULL,
            order_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            to_openid VARCHAR(64),
            template_id VARCHAR(128) NOT NULL,
            page VARCHAR(255),
            payload JSONB NOT NULL,
            client_msg_id VARCHAR(128) NOT NULL UNIQUE,
            status VARCHAR(16) NOT NULL DEFAULT 'pending',
            attempts INTEGER NOT NULL DEFAULT 0,
            next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            error_code VARCHAR(16),
            error_msg TEXT,
            sent_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_wechat_notification_status_due "
        "ON wechat_notification (status, next_attempt_at)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_wechat_notification_order ON wechat_notification (order_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_wechat_notification_user "
        "ON wechat_notification (user_id, created_at)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS wechat_notification")
    op.execute("DROP TABLE IF EXISTS user_wechat_binding")
