"""S3 用户管理：内置角色展示名对齐规格（跟单人 / 销售/报单人）。

Revision ID: 20261203_0002
Revises: 20261203_0001
Create Date: 2026-12-03
"""

import sqlalchemy as sa

from alembic import op

revision = "20261203_0002"
down_revision = "20261203_0001"
branch_labels = None
depends_on = None

# 阶段 3 §3.5 与阶段 4 §4.2 的角色展示名；0001 种下的「运营 / 销售」与之不一致。
RENAMES: tuple[tuple[str, str, str], ...] = (
    ("admin", "管理员", "全部数据"),
    ("operations", "跟单人", "全部订单"),
    ("finance", "财务", "财务数据 + 必要订单"),
    ("sales", "销售/报单人", "仅本人订单及维护门店"),
)


def upgrade() -> None:
    connection = op.get_bind()
    for code, name, description in RENAMES:
        # 只改内置角色，自定义角色同名不受影响。
        connection.execute(
            sa.text(
                "UPDATE roles SET name = :name, description = :description "
                "WHERE code = :code AND is_builtin"
            ),
            {"code": code, "name": name, "description": description},
        )


def downgrade() -> None:
    connection = op.get_bind()
    legacy = (
        ("admin", "管理员", "全部数据"),
        ("operations", "运营", "全部订单"),
        ("finance", "财务", "财务数据 + 必要订单"),
        ("sales", "销售", "本人及本人维护门店"),
    )
    for code, name, description in legacy:
        connection.execute(
            sa.text(
                "UPDATE roles SET name = :name, description = :description "
                "WHERE code = :code AND is_builtin"
            ),
            {"code": code, "name": name, "description": description},
        )
