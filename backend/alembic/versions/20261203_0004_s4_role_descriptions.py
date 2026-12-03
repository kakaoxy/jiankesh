"""S4 角色与权限：内置角色名称/描述对齐 docs/Base 与阶段 4 §3.3 画板。

Revision ID: 20261203_0004
Revises: 20261203_0003
Create Date: 2026-12-03
"""

import sqlalchemy as sa

from alembic import op

revision = "20261203_0004"
down_revision = "20261203_0003"
branch_labels = None
depends_on = None

# 角色名以 docs/Base/项目基础信息.md 的角色表为准（`跟单人（运营）`）；描述取阶段 4 §3.3 画板文案。
# `roles.name` 全站唯一，用户管理的角色胶囊/筛选同样渲染该字段，因此不引入第二套展示名。
ROLE_LABELS: tuple[tuple[str, str, str], ...] = (
    ("admin", "管理员", "全量功能、全量数据与系统配置"),
    ("operations", "跟单人（运营）", "全部订单、配单、案件进度与银行政策"),
    ("finance", "财务", "财务订单、应收应付与绩效锁定"),
    ("sales", "销售/报单人", "本人订单、本人维护门店与业务确认"),
)

LEGACY: tuple[tuple[str, str, str], ...] = (
    ("admin", "管理员", "全部数据"),
    ("operations", "跟单人", "全部订单"),
    ("finance", "财务", "财务数据 + 必要订单"),
    ("sales", "销售/报单人", "仅本人订单及维护门店"),
)


def _apply(rows: tuple[tuple[str, str, str], ...]) -> None:
    connection = op.get_bind()
    for code, name, description in rows:
        # 只改内置角色，自定义角色同码不受影响。
        connection.execute(
            sa.text(
                "UPDATE roles SET name = :name, description = :description "
                "WHERE code = :code AND is_builtin"
            ),
            {"code": code, "name": name, "description": description},
        )


def upgrade() -> None:
    _apply(ROLE_LABELS)


def downgrade() -> None:
    _apply(LEGACY)
