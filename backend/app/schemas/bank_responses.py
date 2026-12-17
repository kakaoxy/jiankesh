"""合作银行与政策契约的响应模型：银行/机构详情、名册、政策版本与匹配结果。"""

from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, field_serializer

from app.schemas.bank_types import (
    BankStatus,
    BranchLevel,
    PolicyStatus,
    PolicyValueMode,
    ResolveReason,
    _serialize_datetime,
    _serialize_decimal,
)


class BankBranchRef(BaseModel):
    id: int
    name: str
    full_name: str
    level: BranchLevel
    district: str
    status: BankStatus
    officers_active: int


class BankRef(BaseModel):
    id: int
    name: str
    short_name: str
    status: BankStatus


class BankOption(BaseModel):
    """报单/筛选用的银行下拉项：只暴露 id 与销售端可见简称。"""

    id: int
    short_name: str


class BankResponse(BaseModel):
    id: int
    name: str
    short_name: str
    status: BankStatus
    remark: str | None
    branches: list[BankBranchRef]
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def _serialize_times(self, value: datetime) -> str | None:
        return _serialize_datetime(value)


class OfficerStats(BaseModel):
    active: int
    left: int
    total: int


class PolicyRateTier(BaseModel):
    """政策版本的返点档位（金额单位元，十进制字符串输出）。"""

    id: int
    min_amount: Decimal
    pub_rate: Decimal | None
    pri_rate: Decimal | None
    company_pub_rate: Decimal | None
    company_pri_rate: Decimal | None
    company_sub_rate: Decimal | None

    @field_serializer(
        "min_amount",
        "pub_rate",
        "pri_rate",
        "company_pub_rate",
        "company_pri_rate",
        "company_sub_rate",
    )
    def _serialize_amounts(self, value: Decimal | None) -> str | None:
        return _serialize_decimal(value)


class PolicySummary(BaseModel):
    id: int
    version_no: int
    pub_rate: Decimal | None
    pri_rate: Decimal | None
    company_pub_rate: Decimal | None
    company_pri_rate: Decimal | None
    company_sub_rate: Decimal | None
    rate_tiers: list[PolicyRateTier] | None = None
    stage_mode: PolicyValueMode | None
    stage_value: Decimal | None
    stage_note: str | None
    special_mode: PolicyValueMode | None
    special_value: Decimal | None
    special_note: str | None
    effective_from: date
    effective_to: date | None
    is_current: bool
    status: PolicyStatus

    @field_serializer(
        "pub_rate",
        "pri_rate",
        "company_pub_rate",
        "company_pri_rate",
        "company_sub_rate",
        "stage_value",
        "special_value",
    )
    def _serialize_rates(self, value: Decimal | None) -> str | None:
        return _serialize_decimal(value)


class BranchDetailResponse(BaseModel):
    id: int
    bank: BankRef
    name: str
    full_name: str
    level: BranchLevel
    city: str
    district: str
    address: str | None
    phone: str
    contact_department: str | None
    contact_name: str | None
    status: BankStatus
    remark: str | None
    sort_order: int
    created_at: datetime
    created_by_name: str | None
    updated_at: datetime
    current_policy: PolicySummary | None
    policy_version_count: int
    officer_stats: OfficerStats

    @field_serializer("created_at", "updated_at")
    def _serialize_times(self, value: datetime) -> str | None:
        return _serialize_datetime(value)


class BankRosterItem(BaseModel):
    branch_id: int
    bank_id: int
    bank_name: str
    bank_short_name: str
    bank_status: BankStatus
    branch_name: str
    full_name: str
    level: BranchLevel
    city: str
    district: str
    status: BankStatus
    pub_rate: Decimal | None
    pri_rate: Decimal | None
    company_pub_rate: Decimal | None
    company_pri_rate: Decimal | None
    company_sub_rate: Decimal | None
    stage_mode: PolicyValueMode | None
    stage_value: Decimal | None
    stage_note: str | None
    special_mode: PolicyValueMode | None
    special_value: Decimal | None
    special_note: str | None
    effective_from: date | None
    rate_tier_count: int = 0
    officers_active: int
    officers_left: int
    updated_at: datetime

    @field_serializer(
        "pub_rate",
        "pri_rate",
        "company_pub_rate",
        "company_pri_rate",
        "company_sub_rate",
        "stage_value",
        "special_value",
    )
    def _serialize_rates(self, value: Decimal | None) -> str | None:
        return _serialize_decimal(value)

    @field_serializer("updated_at")
    def _serialize_times(self, value: datetime) -> str | None:
        return _serialize_datetime(value)


class BankRosterSummary(BaseModel):
    bank_count: int
    district_count: int
    pub_bank_count: int
    max_pub_rate: Decimal | None
    pri_bank_count: int
    max_pri_rate: Decimal | None
    officer_active_total: int
    covered_branch_count: int
    branch_total: int
    updated_at: datetime | None

    @field_serializer("max_pub_rate", "max_pri_rate")
    def _serialize_rates(self, value: Decimal | None) -> str | None:
        return _serialize_decimal(value)

    @field_serializer("updated_at")
    def _serialize_times(self, value: datetime | None) -> str | None:
        return _serialize_datetime(value)


class BankRosterResponse(BaseModel):
    items: list[BankRosterItem]
    summary: BankRosterSummary
    # 只保存了银行、尚未建机构的银行：不进名册/KPI，但要能在“新建机构”里被选到。
    unassigned_banks: list[BankRef] = []


class PolicyVersionResponse(BaseModel):
    id: int
    branch_id: int
    version_no: int
    pub_rate: Decimal | None
    pri_rate: Decimal | None
    company_pub_rate: Decimal | None
    company_pri_rate: Decimal | None
    company_sub_rate: Decimal | None
    rate_tiers: list[PolicyRateTier] | None = None
    stage_mode: PolicyValueMode | None
    stage_value: Decimal | None
    stage_note: str | None
    special_mode: PolicyValueMode | None
    special_value: Decimal | None
    special_note: str | None
    effective_from: date
    effective_to: date | None
    is_current: bool
    status: PolicyStatus
    order_signed_count: int | None = None
    change_note: str | None
    published_by: int | None
    published_by_name: str | None
    published_at: datetime

    @field_serializer(
        "pub_rate",
        "pri_rate",
        "company_pub_rate",
        "company_pri_rate",
        "company_sub_rate",
        "stage_value",
        "special_value",
    )
    def _serialize_rates(self, value: Decimal | None) -> str | None:
        return _serialize_decimal(value)

    @field_serializer("published_at")
    def _serialize_times(self, value: datetime) -> str | None:
        return _serialize_datetime(value)


class BankPolicyListResponse(BaseModel):
    items: list[PolicyVersionResponse]


class PolicyResolveResponse(BaseModel):
    sign_date: date
    matched: PolicySummary | None
    matched_tier: PolicyRateTier | None = None
    reason: ResolveReason
    message: str
    version_count: int
    next_effective_from: date | None
