"""商户账本模型（032 D3）：按单一账，归订单销售人个人，不进入公司账。

关联全部使用逻辑外键（`order_id` / `ledger_id`），不建数据库外键约束（BE-03）；
金额一律 Numeric，时间戳 DateTime(timezone=True)，支付日期 Date。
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
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class OrderMerchantLedger(Base):
    """订单商户账本政策：一单一账，points_rate 为千分比（‰），派生金额不落库。"""

    __tablename__ = "order_merchant_ledgers"
    __table_args__ = (
        CheckConstraint("points_rate >= 0 AND points_rate <= 1000", name="points_rate"),
        CheckConstraint("stage_amount >= 0", name="stage_amount"),
        CheckConstraint("special_amount >= 0", name="special_amount"),
        CheckConstraint(
            "adjust_direction IN ('increase', 'decrease', 'none')", name="adjust_direction"
        ),
        CheckConstraint("adjust_amount >= 0", name="adjust_amount"),
        Index("uq_order_merchant_ledgers_order", "order_id", unique=True),
        Index("ix_order_merchant_ledgers_owner", "owner_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    owner_id: Mapped[int] = mapped_column(Integer, nullable=False)
    points_rate: Mapped[Decimal] = mapped_column(
        Numeric(8, 3), nullable=False, default=Decimal("0"), server_default="0"
    )
    stage_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    stage_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    special_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    special_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    adjust_direction: Mapped[str] = mapped_column(
        String(10), nullable=False, default="none", server_default="none"
    )
    adjust_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class OrderMerchantLedgerPayment(Base):
    """商户账本支付流水：只增不删改（D7）。"""

    __tablename__ = "order_merchant_ledger_payments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="amount"),
        Index("ix_order_merchant_ledger_payments_ledger", "ledger_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ledger_id: Mapped[int] = mapped_column(Integer, nullable=False)
    pay_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class OrderMerchantLedgerLog(Base):
    """商户账本操作记录：动作词表固定，只追加。"""

    __tablename__ = "order_merchant_ledger_logs"
    __table_args__ = (
        CheckConstraint(
            "action IN ('新建报单时填写', '确认时填商户政策', '修改商户政策', '添加支付')",
            name="action",
        ),
        Index("ix_order_merchant_ledger_logs_ledger", "ledger_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ledger_id: Mapped[int] = mapped_column(Integer, nullable=False)
    actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actor_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    detail: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
