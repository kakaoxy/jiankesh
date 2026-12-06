"""合作银行与政策接口的 Pydantic 契约（spec 002 §6）。"""

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)
from pydantic_core import PydanticCustomError

BankStatus = Literal["active", "disabled"]
BranchLevel = Literal["headquarters", "branch", "sub_branch", "business_dept"]
PolicyStatus = Literal["pending", "effective", "stopped"]
PolicyValueMode = Literal["amount", "ratio"]
ResolveReason = Literal[
    "matched", "amount_required", "below_min_amount", "before_first", "no_version", "no_policy"
]

SHANGHAI = ZoneInfo("Asia/Shanghai")


def _serialize_datetime(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(SHANGHAI).isoformat(timespec="seconds")


def _trimmed(value: object, minimum: int, maximum: int) -> object:
    if not isinstance(value, str):
        return value
    trimmed = value.strip()
    if not minimum <= len(trimmed) <= maximum:
        raise PydanticCustomError(
            "invalid_length",
            "长度需在 {minimum}–{maximum} 个字符之间",
            {"minimum": minimum, "maximum": maximum},
        )
    return trimmed


def _optional_text(value: object, maximum: int) -> object:
    if value is None:
        return None
    if not isinstance(value, str):
        return value
    trimmed = value.strip()
    if len(trimmed) > maximum:
        raise PydanticCustomError(
            "invalid_length",
            "长度不能超过 {maximum} 个字符",
            {"maximum": maximum},
        )
    return trimmed or None


def _serialize_decimal(value: Decimal | None) -> str | None:
    if value is None:
        return None
    # normalize() 会把 10/20/30 变成 1E+1/2E+1/3E+1；转普通十进制字符串再交给前端。
    return format(value.normalize(), "f")


class BankCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=100)
    short_name: str = Field(min_length=2, max_length=20)
    status: BankStatus = "active"
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 2, 100)

    @field_validator("short_name", mode="before")
    @classmethod
    def _clean_short_name(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)


class BankUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=100)
    short_name: str | None = Field(default=None, min_length=2, max_length=20)
    status: BankStatus | None = None
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 2, 100)

    @field_validator("short_name", mode="before")
    @classmethod
    def _clean_short_name(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)

    @model_validator(mode="after")
    def _require_one_field(self) -> "BankUpdate":
        if not self.model_fields_set:
            raise ValueError("至少提供一项修改内容")
        return self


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
    sub_rate: Decimal | None
    company_pub_rate: Decimal | None
    company_pri_rate: Decimal | None
    company_sub_rate: Decimal | None

    @field_serializer(
        "min_amount",
        "pub_rate",
        "pri_rate",
        "sub_rate",
        "company_pub_rate",
        "company_pri_rate",
        "company_sub_rate",
    )
    def _serialize_amounts(self, value: Decimal | None) -> str | None:
        return _serialize_decimal(value)


class PolicyRateTierRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    min_amount: Decimal
    pub_rate: Decimal | None = None
    pri_rate: Decimal | None = None
    sub_rate: Decimal | None = None
    company_pub_rate: Decimal | None = None
    company_pri_rate: Decimal | None = None
    company_sub_rate: Decimal | None = None


class PolicySummary(BaseModel):
    id: int
    version_no: int
    pub_rate: Decimal | None
    pri_rate: Decimal | None
    sub_rate: Decimal | None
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
        "sub_rate",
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
    sub_rate: Decimal | None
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
        "sub_rate",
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


class BankRosterFilter(BaseModel):
    q: str | None = Field(default=None, max_length=64)
    bank_id: int | None = None
    staff: Literal["all", "has", "none"] = "all"

    @field_validator("q", mode="before")
    @classmethod
    def _clean_q(cls, value: object) -> object:
        return _optional_text(value, 64)


class BankRosterResponse(BaseModel):
    items: list[BankRosterItem]
    summary: BankRosterSummary
    # 只保存了银行、尚未建机构的银行：不进名册/KPI，但要能在“新建机构”里被选到。
    unassigned_banks: list[BankRef] = []


class BranchCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    bank_id: int
    name: str = Field(min_length=2, max_length=50)
    full_name: str = Field(min_length=2, max_length=200)
    level: BranchLevel = "branch"
    city: str = Field(min_length=2, max_length=20)
    district: str = Field(min_length=2, max_length=20)
    address: str | None = Field(default=None, max_length=200)
    phone: str = Field(min_length=7, max_length=30)
    contact_department: str | None = Field(default=None, max_length=50)
    contact_name: str | None = Field(default=None, max_length=20)
    status: BankStatus = "active"
    sort_order: int | None = Field(default=None, ge=0)
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 2, 50)

    @field_validator("full_name", mode="before")
    @classmethod
    def _clean_full_name(cls, value: object) -> object:
        return _trimmed(value, 2, 200)

    @field_validator("city", mode="before")
    @classmethod
    def _clean_city(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("district", mode="before")
    @classmethod
    def _clean_district(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("phone", mode="before")
    @classmethod
    def _clean_phone(cls, value: object) -> object:
        return _trimmed(value, 7, 30)

    @field_validator("address", mode="before")
    @classmethod
    def _clean_address(cls, value: object) -> object:
        return _optional_text(value, 200)

    @field_validator("contact_department", mode="before")
    @classmethod
    def _clean_contact_department(cls, value: object) -> object:
        return _optional_text(value, 50)

    @field_validator("contact_name", mode="before")
    @classmethod
    def _clean_contact_name(cls, value: object) -> object:
        return _optional_text(value, 20)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)


class BranchUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=50)
    full_name: str | None = Field(default=None, min_length=2, max_length=200)
    level: BranchLevel | None = None
    city: str | None = Field(default=None, min_length=2, max_length=20)
    district: str | None = Field(default=None, min_length=2, max_length=20)
    address: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, min_length=7, max_length=30)
    contact_department: str | None = Field(default=None, max_length=50)
    contact_name: str | None = Field(default=None, max_length=20)
    status: BankStatus | None = None
    sort_order: int | None = Field(default=None, ge=0)
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 2, 50)

    @field_validator("full_name", mode="before")
    @classmethod
    def _clean_full_name(cls, value: object) -> object:
        return _trimmed(value, 2, 200)

    @field_validator("city", mode="before")
    @classmethod
    def _clean_city(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("district", mode="before")
    @classmethod
    def _clean_district(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("phone", mode="before")
    @classmethod
    def _clean_phone(cls, value: object) -> object:
        return _optional_text(value, 30)

    @field_validator("address", mode="before")
    @classmethod
    def _clean_address(cls, value: object) -> object:
        return _optional_text(value, 200)

    @field_validator("contact_department", mode="before")
    @classmethod
    def _clean_contact_department(cls, value: object) -> object:
        return _optional_text(value, 50)

    @field_validator("contact_name", mode="before")
    @classmethod
    def _clean_contact_name(cls, value: object) -> object:
        return _optional_text(value, 20)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)

    @model_validator(mode="after")
    def _require_one_field(self) -> "BranchUpdate":
        if not self.model_fields_set:
            raise ValueError("至少提供一项修改内容")
        return self


class PolicyVersionResponse(BaseModel):
    id: int
    branch_id: int
    version_no: int
    pub_rate: Decimal | None
    pri_rate: Decimal | None
    sub_rate: Decimal | None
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
        "sub_rate",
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


class PolicyPublishRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pub_rate: Decimal | None = None
    pri_rate: Decimal | None = None
    sub_rate: Decimal | None = None
    company_pub_rate: Decimal | None = None
    company_pri_rate: Decimal | None = None
    company_sub_rate: Decimal | None = None
    rate_tiers: list[PolicyRateTierRequest] | None = None
    stage_mode: PolicyValueMode | None = None
    stage_value: Decimal | None = None
    stage_note: str | None = Field(default=None, max_length=200)
    special_mode: PolicyValueMode | None = None
    special_value: Decimal | None = None
    special_note: str | None = Field(default=None, max_length=200)
    effective_from: date
    change_note: str | None = Field(default=None, max_length=500)

    @field_validator("stage_note", mode="before")
    @classmethod
    def _clean_stage_note(cls, value: object) -> object:
        return _optional_text(value, 200)

    @field_validator("special_note", mode="before")
    @classmethod
    def _clean_special_note(cls, value: object) -> object:
        return _optional_text(value, 200)

    @field_validator("change_note", mode="before")
    @classmethod
    def _clean_change_note(cls, value: object) -> object:
        return _optional_text(value, 500)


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
