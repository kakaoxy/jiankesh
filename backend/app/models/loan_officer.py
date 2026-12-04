"""信贷员模型（spec 002 §5.5）。

同一人可在多家机构分别建档；手机号按机构内唯一（逻辑外键，无数据库 FK）。
"""

from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class LoanOfficer(Base):
    __tablename__ = "loan_officers"
    __table_args__ = (
        UniqueConstraint("branch_id", "phone", name="uq_loan_officers_branch_phone"),
        CheckConstraint("char_length(name) BETWEEN 2 AND 20", name="name_len"),
        CheckConstraint("status IN ('active', 'left')", name="status"),
        CheckConstraint(
            "(status = 'left' AND leave_date IS NOT NULL) "
            "OR (status = 'active' AND leave_date IS NULL)",
            name="leave_date",
        ),
        Index("ix_loan_officers_branch", "branch_id"),
        Index("ix_loan_officers_branch_status", "branch_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    branch_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(20), nullable=False)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    other_contact: Mapped[str | None] = mapped_column(String(50), nullable=True)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="active", server_default="active"
    )
    leave_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    remark: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
