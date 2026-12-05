"""门店经纪人模型（spec 003 §5.2）。

经纪人必须挂在门店下（逻辑外键 merchant_stores.id），手机号选填。
"""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class MerchantAgent(Base):
    __tablename__ = "merchant_agents"
    __table_args__ = (
        CheckConstraint("char_length(name) BETWEEN 2 AND 20", name="ck_merchant_agents_name_len"),
        CheckConstraint("status IN ('active', 'disabled')", name="ck_merchant_agents_status"),
        CheckConstraint(
            "phone IS NULL OR phone ~ '^1[3-9][0-9]{9}$'",
            name="ck_merchant_agents_phone_format",
        ),
        Index("ix_merchant_agents_store", "store_id"),
        Index("ix_merchant_agents_store_status", "store_id", "status"),
        Index("ix_merchant_agents_phone", "phone"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    store_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(20), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="active", server_default="active"
    )
    remark: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
