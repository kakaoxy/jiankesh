"""S4 角色与权限：50 项业务权限字典与内置角色默认授权幂等种子。

Revision ID: 20261203_0003
Revises: 20261203_0002
Create Date: 2026-12-03
"""

import sqlalchemy as sa

from alembic import op
from app.core.business_permissions import (
    APPLICABLE_KEYS,
    FINANCE_DEFAULTS,
    OPERATIONS_DEFAULTS,
    SALES_DEFAULTS,
)

revision = "20261203_0003"
down_revision = "20261203_0002"
branch_labels = None
depends_on = None

# 阶段 4 §4.2：admin 固定 41 项可授予业务权限，其余按工程基线。
ROLE_DEFAULTS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("admin", APPLICABLE_KEYS),
    ("operations", OPERATIONS_DEFAULTS),
    ("finance", FINANCE_DEFAULTS),
    ("sales", SALES_DEFAULTS),
)


def upgrade() -> None:
    connection = op.get_bind()
    for code, keys in ROLE_DEFAULTS:
        role_id = connection.scalar(
            sa.text("SELECT id FROM roles WHERE code = :code AND is_builtin"), {"code": code}
        )
        if role_id is None:
            continue
        for key in keys:
            # 幂等：已存在的授权不重复写入。
            connection.execute(
                sa.text(
                    "INSERT INTO role_permissions (role_id, permission_key) "
                    "VALUES (:role_id, :key) ON CONFLICT DO NOTHING"
                ),
                {"role_id": role_id, "key": key},
            )


def downgrade() -> None:
    connection = op.get_bind()
    for code, keys in ROLE_DEFAULTS:
        role_id = connection.scalar(
            sa.text("SELECT id FROM roles WHERE code = :code AND is_builtin"), {"code": code}
        )
        if role_id is None:
            continue
        connection.execute(
            sa.text(
                "DELETE FROM role_permissions WHERE role_id = :role_id "
                "AND permission_key = ANY(:keys)"
            ),
            {"role_id": role_id, "keys": list(keys)},
        )
