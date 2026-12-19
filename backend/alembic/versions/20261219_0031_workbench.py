"""工作台报单人分组：分组表与成员表（一人最多一组）。

Revision ID: 20261219_0031
Revises: 20261218_0030
Create Date: 2026-12-19

幂等：CREATE TABLE / INDEX IF NOT EXISTS；不修改既有表、不回填、不预置数据。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261219_0031"
down_revision: str | None = "20261218_0030"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS workbench_reporter_groups (
            id SERIAL PRIMARY KEY,
            name VARCHAR(20) NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            updated_by_id INTEGER,
            updated_by_name VARCHAR(20),
            CONSTRAINT uq_workbench_reporter_groups_name UNIQUE (name)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_workbench_reporter_groups_sort "
        "ON workbench_reporter_groups (sort_order, id)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS workbench_reporter_group_members (
            user_id INTEGER PRIMARY KEY,
            group_id INTEGER NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_workbench_reporter_group_members_group "
        "ON workbench_reporter_group_members (group_id)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_workbench_reporter_group_members_group")
    op.execute("DROP TABLE IF EXISTS workbench_reporter_group_members")
    op.execute("DROP INDEX IF EXISTS ix_workbench_reporter_groups_sort")
    op.execute("DROP TABLE IF EXISTS workbench_reporter_groups")
