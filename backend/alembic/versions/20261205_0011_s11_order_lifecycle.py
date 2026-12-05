"""订单生命周期补丁：完结时间列与待审批改派唯一约束（spec 007 §12.1）。

Revision ID: 20261205_0011
Revises: 20261205_0010
Create Date: 2026-12-05

幂等：列存在则跳过，索引用 `IF NOT EXISTS`；重复的待审批改派先清理（保留最早一条、
其余标记驳回）再建部分唯一索引，重复执行不报错且保留历史记录。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261205_0011"
down_revision: str | None = "20261205_0010"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def _inspector() -> sa.Inspector:
    return sa.inspect(op.get_bind())


def upgrade() -> None:
    """补 `completed_at` 列；清理重复待审批改派并建部分唯一索引。"""
    inspector = _inspector()

    if inspector.has_table("mortgage_orders"):
        columns = {column["name"] for column in inspector.get_columns("mortgage_orders")}
        if "completed_at" not in columns:
            op.add_column(
                "mortgage_orders",
                sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
            )

    if inspector.has_table("order_reassignment_requests"):
        # 历史脏数据：同一订单可能有多条 pending。保留 id 最小（最早）一条，
        # 其余标记为 rejected，避免唯一索引创建失败，同时不删除历史。
        op.execute(
            sa.text(
                "UPDATE order_reassignment_requests AS r SET status = 'rejected', "
                "review_note = COALESCE(r.review_note, '迁移清理：保留最早一条待审批申请') "
                "WHERE r.status = 'pending' AND r.id > ("
                "SELECT MIN(k.id) FROM order_reassignment_requests AS k "
                "WHERE k.order_id = r.order_id AND k.status = 'pending')"
            )
        )
        op.execute(
            sa.text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_order_reassignment_requests_pending "
                "ON order_reassignment_requests (order_id) WHERE status = 'pending'"
            )
        )


def downgrade() -> None:
    """回滚：删部分唯一索引与 `completed_at` 列（状态标记不回滚）。"""
    inspector = _inspector()

    if inspector.has_table("order_reassignment_requests"):
        indexes = {index["name"] for index in inspector.get_indexes("order_reassignment_requests")}
        if "uq_order_reassignment_requests_pending" in indexes:
            op.execute(sa.text("DROP INDEX IF EXISTS uq_order_reassignment_requests_pending"))

    if inspector.has_table("mortgage_orders"):
        columns = {column["name"] for column in inspector.get_columns("mortgage_orders")}
        if "completed_at" in columns:
            op.drop_column("mortgage_orders", "completed_at")
