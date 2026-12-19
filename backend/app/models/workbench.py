"""工作台专用报单人分组模型（058 §4）。

关联全部使用逻辑外键（`xxx_id: int`），不建数据库外键约束（BE-03）。
一人最多一组由 `workbench_reporter_group_members.user_id` 主键保证。
"""

from datetime import datetime

from sqlalchemy import DateTime, Index, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class WorkbenchReporterGroup(Base):
    """工作台报单人分组：仅用于工作台展示与筛选，不影响订单 / 绩效。"""

    __tablename__ = "workbench_reporter_groups"
    __table_args__ = (
        UniqueConstraint("name", name="uq_workbench_reporter_groups_name"),
        Index("ix_workbench_reporter_groups_sort", "sort_order", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(20), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    updated_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)


class WorkbenchReporterGroupMember(Base):
    """分组成员关系：user_id 为主键，保证一人最多加入一个分组。"""

    __tablename__ = "workbench_reporter_group_members"
    __table_args__ = (Index("ix_workbench_reporter_group_members_group", "group_id"),)

    user_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    group_id: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
