"""合作银行与政策契约的请求模型：银行/机构创建更新、名册筛选、政策发布。"""

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.bank_types import (
    BankStatus,
    BranchLevel,
    PolicyValueMode,
    _optional_text,
    _trimmed,
)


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


class BankRosterFilter(BaseModel):
    q: str | None = Field(default=None, max_length=64)
    bank_id: int | None = None
    staff: Literal["all", "has", "none"] = "all"

    @field_validator("q", mode="before")
    @classmethod
    def _clean_q(cls, value: object) -> object:
        return _optional_text(value, 64)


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


class PolicyRateTierRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    min_amount: Decimal
    pub_rate: Decimal | None = None
    pri_rate: Decimal | None = None
    company_pub_rate: Decimal | None = None
    company_pri_rate: Decimal | None = None
    company_sub_rate: Decimal | None = None


class PolicyPublishRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pub_rate: Decimal | None = None
    pri_rate: Decimal | None = None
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
