"""订单响应契约：详情、时间线、附件、改派与看板统计。"""

import datetime as dt
from datetime import date, datetime, time
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer

from app.core.attachments import AttachmentCategory, AttachmentStage
from app.schemas.order.common import (
    ApprovalResult,
    BusinessConfirm,
    DisbursementCondition,
    LoanCount,
    LoanMethod,
    Marriage,
    SalesPolicyMode,
    SalesPolicySide,
    Stage,
    Supervision,
    SupervisionAgency,
    WorkType,
    _iso_cn,
)


class OrderNumberPreview(BaseModel):
    """订单编号建议值：只读预览，提交时以事务内校验为准。"""

    order_no: str


class AttachmentResponse(BaseModel):
    """附件元数据；磁盘路径不下发，只用受权限保护的下载地址。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    order_id: int
    stage: AttachmentStage = Field(validation_alias="attachment_stage")
    category: AttachmentCategory
    original_name: str
    content_type: str
    size_bytes: int
    uploaded_by: int | None
    uploaded_by_name: str | None
    uploaded_at: datetime
    download_url: str = ""

    @field_serializer("uploaded_at", when_used="json")
    def _serialize_uploaded_at(self, value: datetime) -> str:
        return _iso_cn(value)


class AttachmentStageSummary(BaseModel):
    """某阶段下的资料数量；categories 只包含有数据的分类。"""

    stage: AttachmentStage
    total: int = 0
    categories: dict[str, int] = {}


class AttachmentSummaryResponse(BaseModel):
    """订单资料归档计数，供前端分组标题与空态使用。"""

    total: int = 0
    stages: list[AttachmentStageSummary] = []


MaintenanceGroupKey = Literal["transfer", "certificate", "release"]
MaintenanceState = Literal["done", "partial", "none"]


class TransferMaintenanceGroup(BaseModel):
    """过户资料维护单组：日期 + 该组每个资料位的最新附件 + 派生状态。"""

    key: MaintenanceGroupKey
    name: str
    state: MaintenanceState
    date: dt.date | None = None
    saved_at: datetime | None = None
    saved_by_name: str | None = None
    slots: dict[str, AttachmentResponse | None] = {}

    @field_serializer("date", when_used="json")
    def _serialize_date(self, value: dt.date | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer("saved_at", when_used="json")
    def _serialize_saved_at(self, value: datetime | None) -> str | None:
        return _iso_cn(value) if value else None


class TransferMaintenanceResponse(BaseModel):
    """过户资料维护快照：随订单详情返回，保存接口也返回整份快照。"""

    maintained_count: int = 0
    groups: list[TransferMaintenanceGroup] = []


class OrderEventResponse(BaseModel):
    """时间线条目。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    event_type: str
    title: str
    description: str | None
    actor_id: int | None
    actor_name: str | None
    created_at: datetime

    @field_serializer("created_at", when_used="json")
    def _serialize_created_at(self, value: datetime) -> str:
        return _iso_cn(value)


class OrderReassignmentResponse(BaseModel):
    """改派申请记录。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    order_id: int
    from_branch_id: int | None
    from_branch_name: str | None
    from_officer_id: int | None
    from_officer_name: str | None
    to_branch_id: int
    to_branch_name: str
    to_officer_id: int
    to_officer_name: str
    reason: str
    status: Literal["pending", "approved", "rejected"]
    requested_by: int | None
    requested_by_name: str | None
    requested_at: datetime
    reviewed_by: int | None
    reviewed_by_name: str | None
    reviewed_at: datetime | None
    review_note: str | None

    @field_serializer("requested_at", "reviewed_at", when_used="json")
    def _serialize_times(self, value: datetime | None) -> str | None:
        return _iso_cn(value) if value else None


SalesAllocationRole = Literal["primary", "secondary"]


class OrderSalesAllocationResponse(BaseModel):
    """销售人分配读取项：报单人取剩余，第二销售人取录入比例；由服务端统一生成。"""

    sales_id: int
    sales_name: str
    role: SalesAllocationRole
    contribution_percent: Decimal

    @field_serializer("contribution_percent", when_used="json")
    def _serialize_percent(self, value: Decimal) -> str:
        return f"{value:.2f}"


class OrderResponse(BaseModel):
    """订单详情/列表项；销售视图由服务端把敏感字段置空。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    appointment_no: str
    order_no: str | None
    stage: Stage
    business_confirm: BusinessConfirm
    appointment_date: date
    appointment_time: time | None
    appointment_address: str | None
    customer_name: str | None
    customer_phone: str | None
    customer_id_card: str | None
    marriage: Marriage | None
    work_type: WorkType | None
    special_note: str | None
    store_id: int | None
    store_name: str | None
    agent_id: int | None
    agent_name: str | None
    sales_id: int | None
    sales_name: str | None
    sales_allocations: list[OrderSalesAllocationResponse] = Field(default_factory=list)
    sales_contribution_locked_at: datetime | None = None
    follow_up_id: int | None
    follow_up_name: str | None
    # D13：完整跟单人电话只对本人/管理员/跟单视角下发，前端负责脱敏展示。
    follow_up_phone: str | None = None
    receiver_id: int | None
    receiver_name: str | None
    contact_name: str | None
    contact_phone: str | None
    contract_amount: Decimal | None
    loan_method: LoanMethod | None
    loan_amount: Decimal | None
    commercial_loan_amount: Decimal | None
    fund_loan_amount: Decimal | None
    loan_count: LoanCount | None
    multi_child: bool
    intention_bank_id: int | None
    intention_bank_name: str | None
    intention_bank_short: str | None
    merchant_policy: str | None
    bank_branch_id: int | None
    bank_branch_name: str | None
    bank_full_name: str | None
    bank_short_name: str | None
    bank_id: int | None
    officer_id: int | None
    officer_name: str | None
    officer_phone: str | None
    sales_policy: str | None
    sales_policy_side: SalesPolicySide | None
    sales_policy_rate: Decimal | None
    sales_pub_subsidy: bool
    sales_pub_subsidy_rate: Decimal | None
    sales_stage_mode: SalesPolicyMode | None
    sales_stage_value: Decimal | None
    sales_special_mode: SalesPolicyMode | None
    sales_special_value: Decimal | None
    sales_policy_amount: Decimal | None
    sales_policy_version_no: int | None
    policy_snapshot: dict[str, Any] | None
    supervision: Supervision | None
    supervision_agency: SupervisionAgency | None
    supervision_agency_name: str | None
    has_cost: bool
    cost_amount: Decimal | None
    cost_note: str | None
    sign_date: date | None
    sign_time: time | None
    sign_address: str | None
    property_address: str | None
    approval_date: date | None
    approval_result: ApprovalResult
    approval_bank_branch_id: int | None
    approval_bank_name: str | None
    approval_bank_short: str | None
    approval_amount: Decimal | None
    approval_commercial_amount: Decimal | None
    approval_fund_amount: Decimal | None
    disbursement_condition: DisbursementCondition | None
    approval_note: str | None
    business_confirm_reason: str | None
    business_confirmed_by_name: str | None
    business_confirmed_at: datetime | None
    # 032 D4：销售个人结算确认标记（仅本人可写，不改变财务订单）。
    personal_settled_at: datetime | None
    personal_settled_by: int | None
    personal_settled_by_name: str | None
    disbursement_date: date | None
    disbursement_amount: Decimal | None
    disbursement_commercial_amount: Decimal | None
    disbursement_fund_amount: Decimal | None
    disbursement_note: str | None
    disbursed_at: datetime | None
    finance_order_no: str | None
    cancelled_at: datetime | None
    cancel_reason: str | None
    completed_at: datetime | None
    created_by_name: str | None
    created_at: datetime
    updated_at: datetime
    events: list[OrderEventResponse] = []
    attachments: list[AttachmentResponse] = []
    reassignments: list[OrderReassignmentResponse] = []
    transfer_maintenance: TransferMaintenanceResponse | None = None

    @field_serializer("appointment_time", "sign_time", when_used="json")
    def _serialize_time(self, value: time | None) -> str | None:
        return value.strftime("%H:%M") if value else None

    @field_serializer(
        "contract_amount",
        "loan_amount",
        "commercial_loan_amount",
        "fund_loan_amount",
        "cost_amount",
        "approval_amount",
        "approval_commercial_amount",
        "approval_fund_amount",
        "disbursement_amount",
        "disbursement_commercial_amount",
        "disbursement_fund_amount",
        "sales_policy_rate",
        "sales_pub_subsidy_rate",
        "sales_stage_value",
        "sales_special_value",
        "sales_policy_amount",
        when_used="json",
    )
    def _serialize_money(self, value: Decimal | None) -> str | None:
        return str(value) if value is not None else None

    @field_serializer(
        "appointment_date", "sign_date", "approval_date", "disbursement_date", when_used="json"
    )
    def _serialize_date(self, value: date | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer(
        "business_confirmed_at",
        "personal_settled_at",
        "sales_contribution_locked_at",
        "disbursed_at",
        "cancelled_at",
        "completed_at",
        "created_at",
        "updated_at",
        when_used="json",
    )
    def _serialize_datetime(self, value: datetime | None) -> str | None:
        return _iso_cn(value) if value else None


class OrderListResponse(BaseModel):
    """分页列表。"""

    items: list[OrderResponse]
    total: int
    page: int
    page_size: int


class OrderOption(BaseModel):
    """看板筛选项：id 与名称配对，id 与列表筛选参数一致。"""

    id: int
    name: str


class OrderStatsResponse(BaseModel):
    """当前筛选范围内的订单看板统计；小程序首页所需月度/缺资料字段一并返回。"""

    total: int
    dispatch: int
    sign: int
    approval: int
    disbursed: int
    done: int
    cancelled: int
    pending_confirm: int
    pending_confirm_only: int
    rejected_confirm: int
    total_approved: Decimal
    signed_amount_30d: Decimal
    signed_count_30d: int
    banks: list[OrderOption]
    owners: list[OrderOption]
    earliest_dispatch_at: str | None = None
    # 032 §5.1/D18：小程序首页 KPI 与待办（scope 口径，见服务层说明）。
    sales_total: int = 0
    sales_month_count: int = 0
    sales_month_commercial: Decimal = Decimal("0")
    missing_materials: int = 0
    todo_count: int = 0
    phase_counts: dict[str, int] = {}

    @field_serializer(
        "total_approved", "signed_amount_30d", "sales_month_commercial", when_used="json"
    )
    def _serialize_amounts(self, value: Decimal) -> str:
        return str(value)
