"""财务订单域新增模型（049 §2.2）：回款、应收结算项、员工付款、提醒配置。

关联全部使用逻辑外键（`xxx_id: int`），不建数据库外键约束（BE-03）。
金额一律 Numeric(14, 2)，时间 DateTime(timezone=True)，日期 Date（BE-04 / BE-07）。
"""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class FinanceReceipt(Base):
    """银行回款登记：同一订单可多笔；本期只在订单详情单笔登记。"""

    __tablename__ = "finance_receipts"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount_positive"),
        UniqueConstraint("import_row_id", name="uq_finance_receipts_import_row"),
        Index("ix_finance_receipts_order", "finance_order_id"),
        Index("ix_finance_receipts_import_batch_id", "import_batch_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    receipt_no: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    finance_order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    received_date: Mapped[date] = mapped_column(Date, nullable=False)
    remark: Mapped[str | None] = mapped_column(String(200), nullable=True)
    voucher_storage: Mapped[str | None] = mapped_column(String(8), nullable=True)
    voucher_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    voucher_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # 053/054：批量导入来源（仅新增可空列；单笔登记保持 NULL）。
    import_batch_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    import_row_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    operator_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    operator_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class FinanceReceivableSettlement(Base):
    """应收结算项整项结清明细：每订单每项至多一条。"""

    __tablename__ = "finance_receivable_settlements"
    __table_args__ = (
        UniqueConstraint(
            "finance_order_id", "item_key", name="uq_finance_receivable_settlements_item"
        ),
        CheckConstraint("amount > 0", name="amount_positive"),
        Index("ix_finance_receivable_settlements_order", "finance_order_id"),
        Index("ix_finance_receivable_settlements_receipt", "receipt_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    finance_order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    item_key: Mapped[str] = mapped_column(String(32), nullable=False)
    item_name: Mapped[str] = mapped_column(String(32), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    receipt_id: Mapped[int] = mapped_column(Integer, nullable=False)
    settled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class FinancePayment(Base):
    """员工付款：按积分登记，只冲减应付总额，不按政策项归集。"""

    __tablename__ = "finance_payments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount_positive"),
        Index("ix_finance_payments_order", "finance_order_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    payment_no: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    finance_order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    paid_date: Mapped[date] = mapped_column(Date, nullable=False)
    remark: Mapped[str | None] = mapped_column(String(200), nullable=True)
    voucher_storage: Mapped[str | None] = mapped_column(String(8), nullable=True)
    voucher_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    voucher_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    operator_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    operator_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class FinanceSetting(Base):
    """全局提醒/补贴配置：单行 id=1；不存在时按默认值 60/90/0.300。"""

    __tablename__ = "finance_settings"
    __table_args__ = (
        CheckConstraint(
            "employee_non_advance_days BETWEEN 1 AND 180", name="non_advance_days_range"
        ),
        CheckConstraint("employee_advance_days BETWEEN 1 AND 180", name="advance_days_range"),
        CheckConstraint(
            "advance_subsidy_rate > 0 AND advance_subsidy_rate <= 30", name="advance_rate_range"
        ),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1, server_default="1")
    employee_non_advance_days: Mapped[int] = mapped_column(
        Integer, nullable=False, default=60, server_default="60"
    )
    employee_advance_days: Mapped[int] = mapped_column(
        Integer, nullable=False, default=90, server_default="90"
    )
    advance_subsidy_rate: Mapped[Decimal] = mapped_column(
        Numeric(6, 3), nullable=False, default=Decimal("0.300"), server_default="0.300"
    )
    updated_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class FinanceBranchReminderSetting(Base):
    """按签单机构的回款提醒天数；无行 = 默认 90。"""

    __tablename__ = "finance_branch_reminder_settings"
    __table_args__ = (CheckConstraint("days BETWEEN 1 AND 180", name="days_range"),)

    branch_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    days: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class FinanceOrder(Base):
    """财务订单：签单确认创建，业务确认解锁归档与佣金，放款登记推进状态。"""

    __tablename__ = "finance_orders"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'disbursed')", name="status"),
        Index("ix_finance_orders_status", "status"),
        Index("ix_finance_orders_advance_subsidy", "advance_subsidy"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(Integer, nullable=False, unique=True)
    order_no: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="pending", server_default="pending"
    )
    other_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    archive_ready: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    commission_locked: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    disbursed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 049：财务垫付补贴标记（仅新增列，不回写既有 status/other_cost 语义）。
    advance_subsidy: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    advance_subsidy_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    advance_subsidy_updated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    advance_subsidy_updated_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
