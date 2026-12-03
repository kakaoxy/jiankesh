"""backfill audit_logs module/sensitive to the S5 action dictionary

Revision ID: 20261203_0006
Revises: 20261203_0005
Create Date: 2026-12-03

阶段 5 把 `user.*` 动作的 module 从「系统管理」改为「用户管理」，并修正了三个动作的
敏感位（`user.disable`/`user.enable` false→true、`user.export` true→false）。字典只影响
新写入的行，历史行必须回填，否则按「用户管理」筛选不到旧数据（S5-F02/S5-S01）。

语句全部硬编码、幂等可重复执行，不依赖 `AUDIT_ACTIONS` 的当前内容（字典后续再变时
本迁移的行为保持不变）。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261203_0006"
down_revision: str | None = "20261203_0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_BACKFILL_MODULE = sa.text(
    "UPDATE audit_logs SET module = '用户管理' "
    "WHERE action_code LIKE 'user.%' AND module <> '用户管理'"
)
_BACKFILL_SENSITIVE_TRUE = sa.text(
    "UPDATE audit_logs SET sensitive = true "
    "WHERE action_code IN ('user.disable', 'user.enable') AND sensitive = false"
)
_BACKFILL_SENSITIVE_FALSE = sa.text(
    "UPDATE audit_logs SET sensitive = false WHERE action_code = 'user.export' AND sensitive = true"
)

_REVERT_MODULE = sa.text(
    "UPDATE audit_logs SET module = '系统管理' "
    "WHERE action_code LIKE 'user.%' AND module = '用户管理'"
)
_REVERT_SENSITIVE_TRUE = sa.text(
    "UPDATE audit_logs SET sensitive = false "
    "WHERE action_code IN ('user.disable', 'user.enable') AND sensitive = true"
)
_REVERT_SENSITIVE_FALSE = sa.text(
    "UPDATE audit_logs SET sensitive = true WHERE action_code = 'user.export' AND sensitive = false"
)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("audit_logs"):
        return
    bind.execute(_BACKFILL_MODULE)
    bind.execute(_BACKFILL_SENSITIVE_TRUE)
    bind.execute(_BACKFILL_SENSITIVE_FALSE)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("audit_logs"):
        return
    bind.execute(_REVERT_MODULE)
    bind.execute(_REVERT_SENSITIVE_TRUE)
    bind.execute(_REVERT_SENSITIVE_FALSE)
