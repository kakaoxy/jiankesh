"""商户门店与门店经纪人接口契约（spec 003 §6）。"""

from datetime import UTC, datetime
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

MerchantStatus = Literal["active", "disabled"]
StatusFilter = Literal["all", "active", "disabled"]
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


def _phone(value: object) -> object:
    if value is None:
        return None
    if not isinstance(value, str):
        return value
    trimmed = value.strip()
    return trimmed or None


class MerchantStoreCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    owner_id: int = Field(ge=1)
    name: str = Field(min_length=1, max_length=30)
    company: str | None = Field(default=None, max_length=100)
    district: str | None = Field(default=None, max_length=20)
    area: str | None = Field(default=None, max_length=30)
    address: str | None = Field(default=None, max_length=200)
    invoice_title: str | None = Field(default=None, max_length=100)
    status: MerchantStatus = "active"
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 1, 30)

    @field_validator("company", "invoice_title", mode="before")
    @classmethod
    def _clean_title_text(cls, value: object) -> object:
        return _optional_text(value, 100)

    @field_validator("address", mode="before")
    @classmethod
    def _clean_address(cls, value: object) -> object:
        return _optional_text(value, 200)

    @field_validator("district", mode="before")
    @classmethod
    def _clean_district(cls, value: object) -> object:
        return _optional_text(value, 20)

    @field_validator("area", mode="before")
    @classmethod
    def _clean_area(cls, value: object) -> object:
        return _optional_text(value, 30)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)


class MerchantStoreUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    owner_id: int | None = Field(default=None, ge=1)
    name: str | None = Field(default=None, min_length=1, max_length=30)
    company: str | None = Field(default=None, max_length=100)
    district: str | None = Field(default=None, max_length=20)
    area: str | None = Field(default=None, max_length=30)
    address: str | None = Field(default=None, max_length=200)
    invoice_title: str | None = Field(default=None, max_length=100)
    status: MerchantStatus | None = None
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 1, 30)

    @field_validator("company", "invoice_title", mode="before")
    @classmethod
    def _clean_title_text(cls, value: object) -> object:
        return _optional_text(value, 100)

    @field_validator("address", mode="before")
    @classmethod
    def _clean_address(cls, value: object) -> object:
        return _optional_text(value, 200)

    @field_validator("district", mode="before")
    @classmethod
    def _clean_district(cls, value: object) -> object:
        return _optional_text(value, 20)

    @field_validator("area", mode="before")
    @classmethod
    def _clean_area(cls, value: object) -> object:
        return _optional_text(value, 30)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)

    @model_validator(mode="after")
    def _require_one_field(self) -> "MerchantStoreUpdate":
        if not self.model_fields_set:
            raise ValueError("至少提供一项修改内容")
        return self


class MerchantStoreResponse(BaseModel):
    id: int
    name: str
    company: str | None
    district: str | None
    area: str | None
    address: str | None
    invoice_title: str | None
    status: MerchantStatus
    owner_id: int
    owner_name: str
    owner_status: str
    remark: str | None
    agent_total: int
    agent_active: int
    agent_disabled: int
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def _serialize_times(self, value: datetime) -> str | None:
        return _serialize_datetime(value)


class PaginatedMerchantStores(BaseModel):
    items: list[MerchantStoreResponse]
    total: int
    page: int
    page_size: int


class MissingStoreRef(BaseModel):
    id: int
    name: str
    status: MerchantStatus
    owner_name: str


class MerchantStoreStats(BaseModel):
    store_total: int
    store_active: int
    store_disabled: int
    agent_total: int
    agent_active: int
    agent_disabled: int
    owner_count: int
    missing_agent_store_count: int
    missing_stores: list[MissingStoreRef]
    districts: list[str]
    updated_at: datetime | None

    @field_serializer("updated_at")
    def _serialize_updated_at(self, value: datetime | None) -> str | None:
        return _serialize_datetime(value)


class MerchantStoreOption(BaseModel):
    id: int
    name: str
    owner_id: int
    owner_name: str
    status: MerchantStatus
    agent_total: int
    agent_active: int


class MerchantOwnerOption(BaseModel):
    id: int
    name: str
    status: str
    store_count: int


class MerchantStoreFilter(BaseModel):
    keyword: str | None = Field(default=None, max_length=64)
    owner_id: int | None = None
    district: str | None = Field(default=None, max_length=40)
    status: StatusFilter = "all"
    missing_agents: bool = False
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    @field_validator("keyword", mode="before")
    @classmethod
    def _clean_keyword(cls, value: object) -> object:
        return _optional_text(value, 64)

    @field_validator("district", mode="before")
    @classmethod
    def _clean_district(cls, value: object) -> object:
        return _optional_text(value, 40)


class MerchantAgentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    store_id: int = Field(ge=1)
    name: str = Field(min_length=2, max_length=20)
    phone: str | None = Field(default=None, max_length=20)
    status: MerchantStatus = "active"
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("phone", mode="before")
    @classmethod
    def _clean_phone(cls, value: object) -> object:
        return _phone(value)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)


class MerchantAgentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    store_id: int | None = Field(default=None, ge=1)
    name: str | None = Field(default=None, min_length=2, max_length=20)
    phone: str | None = Field(default=None, max_length=20)
    status: MerchantStatus | None = None
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        if value is None:
            return None
        return _trimmed(value, 2, 20)

    @field_validator("phone", mode="before")
    @classmethod
    def _clean_phone(cls, value: object) -> object:
        return _phone(value)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)

    @model_validator(mode="after")
    def _require_one_field(self) -> "MerchantAgentUpdate":
        if not self.model_fields_set:
            raise ValueError("至少提供一项修改内容")
        return self


class MerchantAgentResponse(BaseModel):
    id: int
    store_id: int
    store_name: str
    store_status: MerchantStatus
    owner_id: int
    owner_name: str
    name: str
    phone: str | None
    phone_masked: bool
    status: MerchantStatus
    remark: str | None
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def _serialize_times(self, value: datetime) -> str | None:
        return _serialize_datetime(value)


class PaginatedMerchantAgents(BaseModel):
    items: list[MerchantAgentResponse]
    total: int
    page: int
    page_size: int


class MerchantAgentStats(BaseModel):
    agent_total: int
    agent_active: int
    agent_disabled: int
    covered_store_count: int
    store_total: int
    missing_agent_store_count: int


class MerchantAgentFilter(BaseModel):
    keyword: str | None = Field(default=None, max_length=64)
    store_id: int | None = None
    owner_id: int | None = None
    status: StatusFilter = "all"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    @field_validator("keyword", mode="before")
    @classmethod
    def _clean_keyword(cls, value: object) -> object:
        return _optional_text(value, 64)


class DeleteStoreResponse(BaseModel):
    deleted_agents: int


class DeleteAgentResponse(BaseModel):
    id: int
