"""合作银行域模型：银行、机构、政策版本（spec 002 §5）。

关联全部使用逻辑外键（`xxx_id: int`），不建数据库外键约束（BE-03）。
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
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Bank(Base):
    """合作银行（开户行）。"""

    __tablename__ = "banks"
    __table_args__ = (
        CheckConstraint("char_length(name) BETWEEN 2 AND 100", name="name_len"),
        CheckConstraint("status IN ('active', 'disabled')", name="status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    short_name: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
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


class BankBranch(Base):
    """银行机构（一行一家机构，路由 [branchId]）。"""

    __tablename__ = "bank_branches"
    __table_args__ = (
        UniqueConstraint("bank_id", "name", name="uq_bank_branches_bank_name"),
        CheckConstraint(
            "level IN ('headquarters', 'branch', 'sub_branch', 'business_dept')",
            name="level",
        ),
        CheckConstraint("status IN ('active', 'disabled')", name="status"),
        Index("ix_bank_branches_bank_id", "bank_id"),
        Index("ix_bank_branches_district", "district"),
        Index("ix_bank_branches_sort", "sort_order"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    bank_id: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(50), nullable=False)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    level: Mapped[str] = mapped_column(
        String(16), nullable=False, default="branch", server_default="branch"
    )
    city: Mapped[str] = mapped_column(String(20), nullable=False)
    district: Mapped[str] = mapped_column(String(20), nullable=False)
    address: Mapped[str | None] = mapped_column(String(200), nullable=True)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    contact_department: Mapped[str | None] = mapped_column(String(50), nullable=True)
    contact_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="active", server_default="active"
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    remark: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    updated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class BankPolicyVersion(Base):
    """银行合作政策版本：只增不改，同一机构同一时刻只有一版现行。"""

    __tablename__ = "bank_policy_versions"
    __table_args__ = (
        UniqueConstraint("branch_id", "version_no", name="uq_bank_policy_versions_branch_version"),
        CheckConstraint("pub_rate IS NULL OR (pub_rate > 0 AND pub_rate <= 30)", name="pub_rate"),
        CheckConstraint("pri_rate IS NULL OR (pri_rate > 0 AND pri_rate <= 30)", name="pri_rate"),
        CheckConstraint("sub_rate IS NULL OR (sub_rate > 0 AND sub_rate <= 30)", name="sub_rate"),
        CheckConstraint(
            "company_pub_rate IS NULL OR (company_pub_rate > 0 AND company_pub_rate <= 30)",
            name="company_pub_rate",
        ),
        CheckConstraint(
            "company_pri_rate IS NULL OR (company_pri_rate > 0 AND company_pri_rate <= 30)",
            name="company_pri_rate",
        ),
        CheckConstraint(
            "company_sub_rate IS NULL OR (company_sub_rate > 0 AND company_sub_rate <= 30)",
            name="company_sub_rate",
        ),
        CheckConstraint(
            "stage_mode IS NULL OR stage_mode IN ('amount', 'ratio')", name="stage_mode"
        ),
        CheckConstraint(
            "(stage_mode IS NULL AND stage_value IS NULL)"
            " OR (stage_mode IS NOT NULL AND stage_value IS NOT NULL)",
            name="stage_pair",
        ),
        CheckConstraint("stage_value IS NULL OR stage_value > 0", name="stage_value"),
        CheckConstraint(
            "special_mode IS NULL OR special_mode IN ('amount', 'ratio')", name="special_mode"
        ),
        CheckConstraint(
            "(special_mode IS NULL AND special_value IS NULL)"
            " OR (special_mode IS NOT NULL AND special_value IS NOT NULL)",
            name="special_pair",
        ),
        CheckConstraint("special_value IS NULL OR special_value > 0", name="special_value"),
        CheckConstraint("effective_to IS NULL OR effective_to >= effective_from", name="range"),
        Index("ix_bank_policy_versions_branch", "branch_id"),
        Index("ix_bank_policy_versions_from", "effective_from"),
        Index("ix_bank_policy_versions_branch_from", "branch_id", "effective_from"),
        # 部分唯一索引：每机构至多一条 is_current=true（spec §5.4）。
        Index(
            "uq_bank_policy_versions_current",
            "branch_id",
            unique=True,
            postgresql_where=text("is_current"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    branch_id: Mapped[int] = mapped_column(Integer, nullable=False)
    version_no: Mapped[int] = mapped_column(Integer, nullable=False)
    pub_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    pri_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    # 员工端对公补贴已废止；列仅作历史归档，新政策不再写入、业务接口不下发。
    sub_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    company_pub_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    company_pri_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    company_sub_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    stage_mode: Mapped[str | None] = mapped_column(String(10), nullable=True)
    stage_value: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    stage_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    special_mode: Mapped[str | None] = mapped_column(String(10), nullable=True)
    special_value: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    special_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    effective_to: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_current: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    change_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    published_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    published_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    published_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class BankPolicyRateTier(Base):
    """政策版本的返点档位：按按揭金额跳点，随版本创建、不可单独修改（spec 002 §5.4.1）。"""

    __tablename__ = "bank_policy_rate_tiers"
    __table_args__ = (
        UniqueConstraint(
            "policy_version_id", "min_amount", name="uq_bank_policy_rate_tiers_amount"
        ),
        # 迁移 0009 以书面全名建表，Base.metadata 命名约定会再前缀表名，故库内为双前缀；
        # 此处同样写全名，保证模型与库内约束名一致，避免 autogenerate 误判。
        CheckConstraint("min_amount >= 0", name="ck_bank_policy_rate_tiers_min_amount"),
        CheckConstraint(
            "pub_rate IS NULL OR (pub_rate > 0 AND pub_rate <= 30)",
            name="ck_bank_policy_rate_tiers_pub_rate",
        ),
        CheckConstraint(
            "pri_rate IS NULL OR (pri_rate > 0 AND pri_rate <= 30)",
            name="ck_bank_policy_rate_tiers_pri_rate",
        ),
        CheckConstraint(
            "sub_rate IS NULL OR (sub_rate > 0 AND sub_rate <= 30)",
            name="ck_bank_policy_rate_tiers_sub_rate",
        ),
        CheckConstraint(
            "company_pub_rate IS NULL OR (company_pub_rate > 0 AND company_pub_rate <= 30)",
            name="ck_bank_policy_rate_tiers_company_pub_rate",
        ),
        CheckConstraint(
            "company_pri_rate IS NULL OR (company_pri_rate > 0 AND company_pri_rate <= 30)",
            name="ck_bank_policy_rate_tiers_company_pri_rate",
        ),
        CheckConstraint(
            "company_sub_rate IS NULL OR (company_sub_rate > 0 AND company_sub_rate <= 30)",
            name="ck_bank_policy_rate_tiers_company_sub_rate",
        ),
        Index("ix_bank_policy_rate_tiers_version", "policy_version_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    policy_version_id: Mapped[int] = mapped_column(Integer, nullable=False)
    min_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    pub_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    pri_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    # 员工端对公补贴已废止；列仅作历史归档，新档位不再写入、业务接口不下发。
    sub_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    company_pub_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    company_pri_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    company_sub_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
