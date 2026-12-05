"""商户门店模型（spec 003 §5.1）。

门店归属一名销售（逻辑外键 users.id），名称全局不唯一；展示编码由 id 生成不落库。
"""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class MerchantStore(Base):
    __tablename__ = "merchant_stores"
    __table_args__ = (
        CheckConstraint("char_length(name) BETWEEN 1 AND 30", name="ck_merchant_stores_name_len"),
        CheckConstraint("status IN ('active', 'disabled')", name="ck_merchant_stores_status"),
        Index("ix_merchant_stores_owner", "owner_id"),
        Index("ix_merchant_stores_owner_status", "owner_id", "status"),
        Index("ix_merchant_stores_district", "district"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(30), nullable=False)
    company: Mapped[str | None] = mapped_column(String(100), nullable=True)
    district: Mapped[str | None] = mapped_column(String(20), nullable=True)
    area: Mapped[str | None] = mapped_column(String(30), nullable=True)
    address: Mapped[str | None] = mapped_column(String(200), nullable=True)
    invoice_title: Mapped[str | None] = mapped_column(String(100), nullable=True)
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
