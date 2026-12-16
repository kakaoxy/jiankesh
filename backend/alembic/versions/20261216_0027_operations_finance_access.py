"""回收内置跟单角色的财务订单查看权限（P1-01）。

Revision ID: 20261216_0027
Revises: 20261216_0026
Create Date: 2026-12-16

049 §3/§9：财务订单仅 finance 与管理员可用，operations/sales 不可用。此前 0003 按
OPERATIONS_DEFAULTS 给 built-in operations 种过 finance.order.view，这里一次性回收；
finance/admin 的授权不变。仅处理 code='operations' 且 is_builtin 的角色。

幂等：upgrade 重复执行只删除该键（第二次 0 行）；downgrade 用 ON CONFLICT DO NOTHING
恢复，重复执行不报错。SQL 硬编码，不拼接标识符。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261216_0027"
down_revision: str | None = "20261216_0026"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        DELETE FROM role_permissions
        WHERE permission_key = 'finance.order.view'
          AND role_id IN (
              SELECT id FROM roles WHERE code = 'operations' AND is_builtin
          )
        """
    )


def downgrade() -> None:
    op.execute(
        """
        INSERT INTO role_permissions (role_id, permission_key)
        SELECT id, 'finance.order.view'
        FROM roles
        WHERE code = 'operations' AND is_builtin
        ON CONFLICT DO NOTHING
        """
    )
