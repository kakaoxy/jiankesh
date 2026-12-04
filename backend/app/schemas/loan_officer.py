"""信贷员接口的 Pydantic 契约（spec 002 §6.11–§6.15）。"""

from datetime import UTC, date, datetime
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

OfficerStatus = Literal["active", "left"]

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


class LoanOfficerCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    branch_id: int
    name: str = Field(min_length=2, max_length=20)
    phone: str = Field(min_length=7, max_length=30)
    other_contact: str | None = Field(default=None, max_length=50)
    status: OfficerStatus = "active"
    leave_date: date | None = None
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("phone", mode="before")
    @classmethod
    def _clean_phone(cls, value: object) -> object:
        return _trimmed(value, 7, 30)

    @field_validator("other_contact", mode="before")
    @classmethod
    def _clean_other_contact(cls, value: object) -> object:
        return _optional_text(value, 50)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)


class LoanOfficerUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    branch_id: int | None = None
    name: str | None = Field(default=None, min_length=2, max_length=20)
    phone: str | None = Field(default=None, min_length=7, max_length=30)
    other_contact: str | None = Field(default=None, max_length=50)
    status: OfficerStatus | None = None
    leave_date: date | None = None
    remark: str | None = Field(default=None, max_length=500)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _trimmed(value, 2, 20)

    @field_validator("phone", mode="before")
    @classmethod
    def _clean_phone(cls, value: object) -> object:
        return _optional_text(value, 30)

    @field_validator("other_contact", mode="before")
    @classmethod
    def _clean_other_contact(cls, value: object) -> object:
        return _optional_text(value, 50)

    @field_validator("remark", mode="before")
    @classmethod
    def _clean_remark(cls, value: object) -> object:
        return _optional_text(value, 500)

    @model_validator(mode="after")
    def _require_one_field(self) -> "LoanOfficerUpdate":
        if not self.model_fields_set:
            raise ValueError("至少提供一项修改内容")
        return self


class LoanOfficerResponse(BaseModel):
    id: int
    bank_id: int
    bank_name: str
    bank_short_name: str
    branch_id: int
    branch_name: str
    name: str
    phone: str
    other_contact: str | None
    status: OfficerStatus
    leave_date: date | None
    remark: str | None
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def _serialize_times(self, value: datetime) -> str | None:
        return _serialize_datetime(value)


class LoanOfficerFilter(BaseModel):
    q: str | None = Field(default=None, max_length=64)
    bank_id: int | None = None
    branch_id: int | None = None
    status: Literal["all", "active", "left"] = "all"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)

    @field_validator("q", mode="before")
    @classmethod
    def _clean_q(cls, value: object) -> object:
        return _optional_text(value, 64)


class PaginatedLoanOfficers(BaseModel):
    items: list[LoanOfficerResponse]
    total: int
    page: int
    page_size: int


class LoanOfficerStats(BaseModel):
    active_total: int
    left_total: int
    total: int
    covered_branch_count: int
    branch_total: int
    month_added: int
    contact_rate: int
