"""S5 操作日志：导出任务表 audit_export_tasks。

Revision ID: 20261203_0005
Revises: 20261203_0004
Create Date: 2026-12-03
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "20261203_0005"
down_revision = "20261203_0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 幂等：已存在的表不重复创建（本地重复执行 upgrade 不报错）。
    if sa.inspect(op.get_bind()).has_table("audit_export_tasks"):
        return
    op.create_table(
        "audit_export_tasks",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("filters_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column("file_path", sa.String(length=500), nullable=True),
        sa.Column("file_size", sa.BigInteger(), nullable=True),
        sa.Column("row_count", sa.Integer(), nullable=True),
        sa.Column("error", sa.String(length=255), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_audit_export_tasks")),
    )
    op.create_index(
        "ix_audit_export_tasks_user_status",
        "audit_export_tasks",
        ["user_id", "status"],
        unique=False,
    )
    op.create_index(
        "ix_audit_export_tasks_created_at", "audit_export_tasks", ["created_at"], unique=False
    )


def downgrade() -> None:
    if not sa.inspect(op.get_bind()).has_table("audit_export_tasks"):
        return
    op.drop_index("ix_audit_export_tasks_created_at", table_name="audit_export_tasks")
    op.drop_index("ix_audit_export_tasks_user_status", table_name="audit_export_tasks")
    op.drop_table("audit_export_tasks")
