"""新增内置角色「签约员」（063）：合同工具按角色授权。

Revision ID: 20261222_0033
Revises: 20261222_0032
Create Date: 2026-12-22

幂等：按 roles.code 唯一索引 ON CONFLICT DO NOTHING，不改写既有角色；不建表、不改列、不回填。
角色不授予任何业务权限（合同工具按角色代码判定），数据范围取最小的 self，避免被当作 all。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from app.core.business_permissions import CONTRACT_SIGNER_ROLE_CODE

revision: str = "20261222_0033"
down_revision: str | None = "20261222_0032"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None

ROLE_NAME = "签约员"
ROLE_DESCRIPTION = "可使用合同工具：生成付款协议、补充条款、违约条款并下载协议文件"
ROLE_DATA_SCOPE = "self"


def upgrade() -> None:
    op.get_bind().execute(
        sa.text(
            "INSERT INTO roles (code, name, description, is_builtin, data_scope) "
            "VALUES (:code, :name, :description, true, :data_scope) "
            "ON CONFLICT (code) DO NOTHING"
        ),
        {
            "code": CONTRACT_SIGNER_ROLE_CODE,
            "name": ROLE_NAME,
            "description": ROLE_DESCRIPTION,
            "data_scope": ROLE_DATA_SCOPE,
        },
    )


def downgrade() -> None:
    connection = op.get_bind()
    # 逻辑外键：先清关联，避免留下孤儿授权/成员行；只删内置角色，不误伤同 code 的自定义角色。
    connection.execute(
        sa.text(
            "DELETE FROM user_roles WHERE role_id IN ("
            "SELECT id FROM roles WHERE code = :code AND is_builtin)"
        ),
        {"code": CONTRACT_SIGNER_ROLE_CODE},
    )
    connection.execute(
        sa.text(
            "DELETE FROM role_permissions WHERE role_id IN ("
            "SELECT id FROM roles WHERE code = :code AND is_builtin)"
        ),
        {"code": CONTRACT_SIGNER_ROLE_CODE},
    )
    connection.execute(
        sa.text("DELETE FROM roles WHERE code = :code AND is_builtin"),
        {"code": CONTRACT_SIGNER_ROLE_CODE},
    )
