"""回款导入域模型（053/054）：导入批次与逐行明细。

关联全部逻辑外键；金额 Numeric(14,2)，时间 DateTime(timezone=True)，日期 Date。
批次口径/解析状态/行匹配字段用于持久化；可确认/异常/已入账/已作废按当前应收数据动态评估。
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
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class FinanceImportBatch(Base):
    __tablename__ = "finance_import_batches"
    __table_args__ = (
        UniqueConstraint("batch_no", name="uq_finance_import_batches_batch_no"),
        CheckConstraint(
            "caliber IN ('company_pub', 'company_pri', 'company_sub', 'stage', 'special')",
            name="ck_finance_import_batches_caliber",
        ),
        CheckConstraint(
            "parse_status IN ('pending', 'parsing', 'parsed', 'failed')",
            name="ck_finance_import_batches_parse_status",
        ),
        CheckConstraint("file_size > 0", name="ck_finance_import_batches_file_size_positive"),
        Index("ix_finance_import_batches_parse_status", "parse_status"),
        Index("ix_finance_import_batches_caliber", "caliber"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    batch_no: Mapped[str] = mapped_column(String(32), nullable=False)
    caliber: Mapped[str] = mapped_column(String(20), nullable=False)
    file_name: Mapped[str] = mapped_column(String(120), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    original_storage: Mapped[str] = mapped_column(String(8), nullable=False)
    original_key: Mapped[str] = mapped_column(String(255), nullable=False)
    uploaded_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    uploaded_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    parse_status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="pending", server_default="pending"
    )
    parse_attempt: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    parse_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    parse_finished_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    parse_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    closed_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    voucher_storage: Mapped[str | None] = mapped_column(String(8), nullable=True)
    voucher_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    voucher_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    voucher_uploaded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    voucher_uploaded_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    voucher_uploaded_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)


class FinanceImportRow(Base):
    __tablename__ = "finance_import_rows"
    __table_args__ = (
        UniqueConstraint("batch_id", "row_no", name="uq_finance_import_rows_batch_row"),
        CheckConstraint(
            "match_method IS NULL OR match_method IN ('auto', 'manual')",
            name="ck_finance_import_rows_match_method",
        ),
        CheckConstraint("row_no > 0", name="ck_finance_import_rows_row_no_positive"),
        Index("ix_finance_import_rows_batch_id", "batch_id"),
        Index("ix_finance_import_rows_finance_order_id", "finance_order_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    batch_id: Mapped[int] = mapped_column(Integer, nullable=False)
    row_no: Mapped[int] = mapped_column(Integer, nullable=False)
    raw_client_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_loan_amount: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_settlement_amount: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_branch_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_received_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    client_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    loan_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    settlement_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    branch_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    received_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    data_issue_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    data_issue_message: Mapped[str | None] = mapped_column(String(255), nullable=True)
    finance_order_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    match_method: Mapped[str | None] = mapped_column(String(8), nullable=True)
    match_issue_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    candidate_order_ids: Mapped[list[int] | None] = mapped_column(JSONB, nullable=True)
    duplicate_flag: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    manual_reason: Mapped[str | None] = mapped_column(String(200), nullable=True)
    matched_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    matched_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    matched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
