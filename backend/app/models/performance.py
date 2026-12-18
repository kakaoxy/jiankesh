"""绩效佣金域：规则版本、管理人、台账、批次、实发、待扣与订单归属锁。"""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class PerformanceRuleVersion(Base):
    __tablename__ = "performance_rule_versions"
    __table_args__ = (
        CheckConstraint("follower_threshold_amount > 0", name="follower_threshold_positive"),
        CheckConstraint("follower_fixed_amount >= 0", name="follower_fixed_non_negative"),
        CheckConstraint("follower_over_rate >= 0", name="follower_rate_non_negative"),
        CheckConstraint("receptionist_amount >= 0", name="receptionist_non_negative"),
        CheckConstraint("manager_rate >= 0", name="manager_rate_non_negative"),
        Index("ix_performance_rule_versions_effective_month", "effective_month"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version_label: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    effective_month: Mapped[date] = mapped_column(Date, unique=True, nullable=False)
    # 0–4 档有序数组；每项 {"up_to_amount": str|null, "rate": str}
    sales_tiers: Mapped[list[dict[str, str | None]]] = mapped_column(JSON, nullable=False)
    follower_threshold_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    follower_fixed_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    follower_over_rate: Mapped[Decimal] = mapped_column(Numeric(6, 3), nullable=False)
    receptionist_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    manager_rate: Mapped[Decimal] = mapped_column(Numeric(6, 3), nullable=False)
    created_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class PerformanceManagerAssignment(Base):
    __tablename__ = "performance_manager_assignments"

    month: Mapped[date] = mapped_column(Date, primary_key=True)
    manager_user_id: Mapped[int] = mapped_column(Integer, nullable=False)
    manager_name: Mapped[str] = mapped_column(String(20), nullable=False)
    assigned_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    assigned_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class PerformanceBatch(Base):
    __tablename__ = "performance_batches"
    __table_args__ = (
        CheckConstraint("kind IN ('auto', 'settle')", name="kind_valid"),
        Index("ix_performance_batches_settled_at", "settled_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    batch_no: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    settled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    operator_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    operator_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # 覆盖签单月字符串 YYYY-MM 的 JSON 数组
    months: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    request_key: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True)
    request_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)


class PerformanceLedgerEntry(Base):
    __tablename__ = "performance_ledger_entries"
    __table_args__ = (
        CheckConstraint("delta_amount <> 0", name="delta_non_zero"),
        CheckConstraint("kind IN ('new', 'adjust')", name="kind_valid"),
        CheckConstraint(
            "role IN ('sales', 'follower', 'receptionist', 'manager')", name="role_valid"
        ),
        CheckConstraint(
            "(kind = 'new' AND delta_amount > 0) OR kind = 'adjust'", name="new_positive"
        ),
        UniqueConstraint("batch_id", "entry_key", name="uq_performance_ledger_batch_entry"),
        Index("ix_performance_ledger_entry_key", "entry_key"),
        Index("ix_performance_ledger_order_id", "order_id"),
        Index("ix_performance_ledger_person_month", "person_id", "sign_month"),
        Index("ix_performance_ledger_sign_month", "sign_month"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    batch_id: Mapped[int] = mapped_column(Integer, nullable=False)
    entry_key: Mapped[str] = mapped_column(String(64), nullable=False)
    order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    sign_month: Mapped[date] = mapped_column(Date, nullable=False)
    person_id: Mapped[int] = mapped_column(Integer, nullable=False)
    person_name: Mapped[str] = mapped_column(String(20), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    delta_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    rate_label: Mapped[str | None] = mapped_column(String(40), nullable=True)
    original_rate_label: Mapped[str | None] = mapped_column(String(40), nullable=True)
    note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class PerformancePayout(Base):
    __tablename__ = "performance_payouts"
    __table_args__ = (
        CheckConstraint("delta_amount >= 0", name="delta_non_negative"),
        CheckConstraint("debt_before_amount >= 0", name="debt_non_negative"),
        CheckConstraint("withheld_amount >= 0", name="withheld_non_negative"),
        CheckConstraint("paid_amount >= 0", name="paid_non_negative"),
        CheckConstraint(
            "withheld_amount <= debt_before_amount AND withheld_amount <= delta_amount",
            name="withheld_bounded",
        ),
        UniqueConstraint("batch_id", "person_id", name="uq_performance_payout_batch_person"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    batch_id: Mapped[int] = mapped_column(Integer, nullable=False)
    person_id: Mapped[int] = mapped_column(Integer, nullable=False)
    person_name: Mapped[str] = mapped_column(String(20), nullable=False)
    delta_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    debt_before_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    withheld_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    paid_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class PerformanceAccount(Base):
    __tablename__ = "performance_accounts"
    __table_args__ = (CheckConstraint("outstanding_debt_amount >= 0", name="debt_non_negative"),)

    person_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    outstanding_debt_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=0, server_default="0"
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class PerformanceOrderLock(Base):
    __tablename__ = "performance_order_locks"

    order_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    locked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    primary_sales_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    primary_sales_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    secondary_sales_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    secondary_sales_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    secondary_share_bp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    follower_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    follower_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    receiver_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    receiver_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
