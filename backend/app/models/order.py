"""按揭订单域模型（spec 007 §12.1）。

关联全部使用逻辑外键（`xxx_id: int`），不建数据库外键约束（BE-03）。
金额一律 Numeric，时间戳 DateTime(timezone=True)，业务日期 Date。
"""

from datetime import date, datetime, time
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Index,
    Integer,
    Numeric,
    String,
    Time,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class MortgageOrder(Base):
    """按揭订单：一行一单，报单阶段只有预约单号，签单确认后写订单号。"""

    __tablename__ = "mortgage_orders"
    __table_args__ = (
        CheckConstraint(
            "stage IN ('dispatch', 'sign', 'approval', 'disbursed', 'done', 'cancelled')",
            name="stage",
        ),
        CheckConstraint(
            "business_confirm IN ('pending', 'confirmed', 'rejected')",
            name="business_confirm",
        ),
        CheckConstraint(
            "approval_result IN ('pending', 'approved', 'rejected')",
            name="approval_result",
        ),
        CheckConstraint(
            "loan_method IS NULL OR loan_method IN ('组合贷', '商贷', '公积金')",
            name="loan_method",
        ),
        CheckConstraint(
            "loan_count IS NULL OR loan_count IN ('首套', '二套')",
            name="loan_count",
        ),
        CheckConstraint(
            "marriage IS NULL OR marriage IN ('已婚', '未婚', '离异')",
            name="marriage",
        ),
        CheckConstraint(
            "work_type IS NULL OR work_type IN ('上班族', '企业主', '灵活就业', '其他')",
            name="work_type",
        ),
        CheckConstraint(
            "supervision IS NULL OR supervision IN ('暂不确定', '不监管', '纯监管', '带押过户')",
            name="supervision",
        ),
        CheckConstraint(
            "supervision_agency IS NULL OR supervision_agency IN ('置业担保', '同策', '其他')",
            name="supervision_agency",
        ),
        CheckConstraint(
            "disbursement_condition IS NULL "
            "OR disbursement_condition IN ('收件收据放款', '新产证放款')",
            name="disbursement_condition",
        ),
        CheckConstraint("contract_amount IS NULL OR contract_amount >= 0", name="contract_amount"),
        CheckConstraint("loan_amount IS NULL OR loan_amount >= 0", name="loan_amount"),
        CheckConstraint(
            "(has_cost AND cost_amount <> 0) OR (NOT has_cost AND cost_amount = 0)",
            name="cost_rule",
        ),
        CheckConstraint(
            "sales_policy_side IS NULL OR sales_policy_side IN ('pub', 'pri')",
            name="sales_policy_side",
        ),
        CheckConstraint(
            "(sales_policy_side IS NULL AND sales_policy_rate IS NULL "
            "AND sales_policy_amount IS NULL AND sales_policy_version_no IS NULL) "
            "OR (sales_policy_side IS NOT NULL AND sales_policy_rate IS NOT NULL "
            "AND sales_policy_amount IS NOT NULL AND sales_policy_version_no IS NOT NULL)",
            name="sales_policy_required",
        ),
        CheckConstraint(
            "(NOT sales_pub_subsidy AND sales_pub_subsidy_rate IS NULL) "
            "OR (sales_pub_subsidy AND sales_policy_side = 'pub' "
            "AND sales_pub_subsidy_rate IS NOT NULL)",
            name="sales_pub_subsidy_rule",
        ),
        CheckConstraint(
            "sales_policy_rate IS NULL OR (sales_policy_rate > 0 AND sales_policy_rate <= 30)",
            name="sales_policy_rate",
        ),
        CheckConstraint(
            "sales_pub_subsidy_rate IS NULL "
            "OR (sales_pub_subsidy_rate > 0 AND sales_pub_subsidy_rate <= 30)",
            name="sales_pub_subsidy_rate",
        ),
        CheckConstraint(
            "sales_stage_mode IS NULL OR sales_stage_mode IN ('amount', 'ratio')",
            name="sales_stage_mode",
        ),
        CheckConstraint(
            "(sales_stage_mode IS NULL AND sales_stage_value IS NULL) "
            "OR (sales_stage_mode IS NOT NULL AND sales_stage_value IS NOT NULL)",
            name="sales_stage_pair",
        ),
        CheckConstraint(
            "sales_stage_value IS NULL OR sales_stage_value > 0",
            name="sales_stage_value",
        ),
        CheckConstraint(
            "sales_special_mode IS NULL OR sales_special_mode IN ('amount', 'ratio')",
            name="sales_special_mode",
        ),
        CheckConstraint(
            "(sales_special_mode IS NULL AND sales_special_value IS NULL) "
            "OR (sales_special_mode IS NOT NULL AND sales_special_value IS NOT NULL)",
            name="sales_special_pair",
        ),
        CheckConstraint(
            "sales_special_value IS NULL OR sales_special_value > 0",
            name="sales_special_value",
        ),
        CheckConstraint(
            "sales_policy_amount IS NULL OR sales_policy_amount >= 0",
            name="sales_policy_amount",
        ),
        CheckConstraint(
            "(secondary_sales_id IS NULL AND secondary_sales_name IS NULL "
            "AND secondary_sales_contribution_percent IS NULL) "
            "OR (secondary_sales_id IS NOT NULL AND secondary_sales_name IS NOT NULL "
            "AND secondary_sales_contribution_percent IS NOT NULL)",
            name="secondary_sales_pair",
        ),
        CheckConstraint(
            "secondary_sales_contribution_percent IS NULL "
            "OR (secondary_sales_contribution_percent > 0 "
            "AND secondary_sales_contribution_percent < 100)",
            name="secondary_sales_contribution_percent",
        ),
        CheckConstraint(
            "secondary_sales_id IS NULL OR sales_id IS NULL OR secondary_sales_id <> sales_id",
            name="secondary_sales_not_primary",
        ),
        CheckConstraint(
            "sales_policy_version_no IS NULL OR sales_policy_version_no > 0",
            name="sales_policy_version_no",
        ),
        CheckConstraint("approval_amount IS NULL OR approval_amount >= 0", name="approval_amount"),
        CheckConstraint(
            "disbursement_amount IS NULL OR disbursement_amount > 0",
            name="disbursement_amount",
        ),
        Index("ix_mortgage_orders_stage", "stage"),
        Index("ix_mortgage_orders_business_confirm", "business_confirm"),
        Index("ix_mortgage_orders_sales", "sales_id"),
        Index("ix_mortgage_orders_follow_up", "follow_up_id"),
        Index("ix_mortgage_orders_bank_branch", "bank_branch_id"),
        Index("ix_mortgage_orders_secondary_sales", "secondary_sales_id"),
        Index("ix_mortgage_orders_sign_date", "sign_date"),
        Index("ix_mortgage_orders_appointment_date", "appointment_date"),
        Index("ix_mortgage_orders_stage_appointment", "stage", "appointment_date"),
        Index("ix_mortgage_orders_updated", "updated_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    appointment_no: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    order_no: Mapped[str | None] = mapped_column(String(20), unique=True, nullable=True)
    stage: Mapped[str] = mapped_column(
        String(16), nullable=False, default="dispatch", server_default="dispatch"
    )
    business_confirm: Mapped[str] = mapped_column(
        String(16), nullable=False, default="pending", server_default="pending"
    )

    # 预约与客户
    appointment_date: Mapped[date] = mapped_column(Date, nullable=False)
    appointment_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    appointment_address: Mapped[str | None] = mapped_column(String(200), nullable=True)
    customer_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    customer_phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    customer_id_card: Mapped[str | None] = mapped_column(String(32), nullable=True)
    marriage: Mapped[str | None] = mapped_column(String(8), nullable=True)
    work_type: Mapped[str | None] = mapped_column(String(8), nullable=True)
    special_note: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # 门店与人员
    store_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    store_name: Mapped[str | None] = mapped_column(String(30), nullable=True)
    agent_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    agent_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    sales_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sales_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # 第二销售人及贡献比例：报单人取剩余；仅签单成立后由财务维护，随绩效月度锁定只读。
    secondary_sales_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    secondary_sales_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    secondary_sales_contribution_percent: Mapped[Decimal | None] = mapped_column(
        Numeric(5, 2), nullable=True
    )
    sales_contribution_locked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    follow_up_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    follow_up_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    receiver_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    receiver_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # 遗留快照，仅用于无 agent_id 的历史单兜底；展示一律读 agent_id 当前档案。
    contact_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    contact_phone: Mapped[str | None] = mapped_column(String(20), nullable=True)

    # 按揭
    contract_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    loan_method: Mapped[str | None] = mapped_column(String(8), nullable=True)
    loan_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    commercial_loan_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    fund_loan_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    loan_count: Mapped[str | None] = mapped_column(String(8), nullable=True)
    multi_child: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    intention_bank_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    intention_bank_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    intention_bank_short: Mapped[str | None] = mapped_column(String(20), nullable=True)
    merchant_policy: Mapped[str | None] = mapped_column(String(200), nullable=True)

    # 签单机构与政策
    bank_branch_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bank_branch_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    bank_full_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    bank_short_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    bank_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    officer_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    officer_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    officer_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    sales_policy: Mapped[str | None] = mapped_column(String(200), nullable=True)
    sales_policy_side: Mapped[str | None] = mapped_column(String(4), nullable=True)
    sales_policy_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    # 员工端对公补贴已废止；仅旧已签单订单保留只读历史值与放款重算兼容，新签单恒为 false。
    sales_pub_subsidy: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    # 同 sales_pub_subsidy：仅旧订单历史留档，新签单恒为 null。
    sales_pub_subsidy_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    sales_stage_mode: Mapped[str | None] = mapped_column(String(8), nullable=True)
    sales_stage_value: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    sales_special_mode: Mapped[str | None] = mapped_column(String(8), nullable=True)
    sales_special_value: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    sales_policy_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    sales_policy_version_no: Mapped[int | None] = mapped_column(Integer, nullable=True)
    policy_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)

    # 监管与成本
    supervision: Mapped[str | None] = mapped_column(String(8), nullable=True)
    supervision_agency: Mapped[str | None] = mapped_column(String(8), nullable=True)
    supervision_agency_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    has_cost: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    cost_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    cost_note: Mapped[str | None] = mapped_column(String(200), nullable=True)

    # 签单确认
    sign_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    sign_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    sign_address: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # 物业地址：按揭房屋所在地址，签单确认必填；历史已签单订单为空。
    property_address: Mapped[str | None] = mapped_column(String(200), nullable=True)

    # 审批
    approval_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    approval_result: Mapped[str] = mapped_column(
        String(16), nullable=False, default="pending", server_default="pending"
    )
    approval_bank_branch_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    approval_bank_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    approval_bank_short: Mapped[str | None] = mapped_column(String(20), nullable=True)
    approval_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    approval_commercial_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), nullable=True
    )
    approval_fund_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    disbursement_condition: Mapped[str | None] = mapped_column(String(16), nullable=True)
    approval_note: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # 业务确认
    business_confirm_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    business_confirmed_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    business_confirmed_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    business_confirmed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    # 销售个人结算确认（032 D4）：按单个人标记，不影响财务订单/应付实付。
    personal_settled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    personal_settled_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    personal_settled_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)

    # 放款与财务
    disbursement_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    disbursement_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    disbursement_commercial_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), nullable=True
    )
    disbursement_fund_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    disbursement_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    disbursed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finance_order_no: Mapped[str | None] = mapped_column(String(32), nullable=True)

    # 取消/完结与审计
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancel_reason: Mapped[str | None] = mapped_column(String(200), nullable=True)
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


class OrderNumberSequence(Base):
    """订单编号月度序列：`SELECT ... FOR UPDATE` 行锁自增，主键防并发建行。"""

    __tablename__ = "order_number_sequences"
    __table_args__ = (CheckConstraint("last_seq >= 0", name="last_seq"),)

    year_month: Mapped[str] = mapped_column(String(6), primary_key=True)
    last_seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class OrderEvent(Base):
    """订单时间线：只追加，不修改。"""

    __tablename__ = "order_events"
    __table_args__ = (Index("ix_order_events_order_created", "order_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actor_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class OrderAttachment(Base):
    """订单附件：开发落本地磁盘、生产落 OSS，stored_path 为相对路径或对象 key。"""

    __tablename__ = "order_attachments"
    __table_args__ = (
        CheckConstraint(
            "category IN ('id_card', 'property', 'property_survey', 'credit', "
            "'social_security', 'other', 'contract', 'income_proof', "
            "'mortgage_application', 'loan_contract', 'receipt', 'new_property', "
            "'mortgage_certificate', 'release_property_survey')",
            name="category",
        ),
        CheckConstraint(
            "attachment_stage IN ('dispatch', 'sign', 'approval', 'disbursed', 'done', 'unknown')",
            name="attachment_stage",
        ),
        CheckConstraint("size_bytes > 0", name="size_bytes"),
        CheckConstraint("attachment_storage IN ('local', 'oss')", name="attachment_storage"),
        Index("ix_order_attachments_order", "order_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    attachment_stage: Mapped[str] = mapped_column(
        String(16), nullable=False, default="unknown", server_default=text("'unknown'")
    )
    category: Mapped[str] = mapped_column(
        String(32), nullable=False, default="other", server_default="other"
    )
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(500), nullable=False)
    attachment_storage: Mapped[str] = mapped_column(
        String(16), nullable=False, default="local", server_default=text("'local'")
    )
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    uploaded_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    uploaded_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class OrderReassignmentRequest(Base):
    """已签单订单的改派申请：必须审批，审批通过才更新订单机构/信贷员。"""

    __tablename__ = "order_reassignment_requests"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'approved', 'rejected')", name="status"),
        Index("ix_order_reassignment_requests_order", "order_id"),
        Index("ix_order_reassignment_requests_status", "status"),
        # 同一订单最多一条待审批申请（与迁移中的部分唯一索引保持一致）。
        Index(
            "uq_order_reassignment_requests_pending",
            "order_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    from_branch_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    from_branch_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    from_officer_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    from_officer_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    to_branch_id: Mapped[int] = mapped_column(Integer, nullable=False)
    to_branch_name: Mapped[str] = mapped_column(String(50), nullable=False)
    to_officer_id: Mapped[int] = mapped_column(Integer, nullable=False)
    to_officer_name: Mapped[str] = mapped_column(String(20), nullable=False)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="pending", server_default="pending"
    )
    requested_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    requested_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    reviewed_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reviewed_by_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_note: Mapped[str | None] = mapped_column(String(500), nullable=True)


class OrderTransferMaintenance(Base):
    """过户资料维护（026）：一行一单，三组业务日期与各组最近维护人/时间。

    组状态（已维护/待补齐/未维护）由「日期 + 该组附件」派生，不落库；
    附件继续落 order_attachments（attachment_stage='disbursed'）。
    """

    __tablename__ = "order_transfer_maintenance"
    __table_args__ = (
        Index(
            "uq_order_transfer_maintenance_order_id",
            "order_id",
            unique=True,
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    transfer_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    cert_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    release_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    transfer_saved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    cert_saved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    release_saved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    transfer_saved_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cert_saved_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    release_saved_by_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    transfer_saved_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    cert_saved_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    release_saved_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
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
