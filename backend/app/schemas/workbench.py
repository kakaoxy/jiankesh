"""工作台模块接口契约（058 §5）：金额为十进制字符串、月份 YYYY-MM。"""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator

from app.schemas.finance_types import Money

WorkbenchScope = Literal["full", "self"]

_DB_ID_MAX = 2_147_483_647
NAME_MAX_LENGTH = 20


def _fmt_pct(value: Decimal) -> str:
    return format(value.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP), "f")


WorkbenchPct = Annotated[Decimal, PlainSerializer(_fmt_pct, return_type=str, when_used="json")]


# ---------- 签单工作台 ----------


class WorkbenchPeriodRange(BaseModel):
    start: date
    end: date


class WorkbenchPeriods(BaseModel):
    day: WorkbenchPeriodRange
    week: WorkbenchPeriodRange
    month: WorkbenchPeriodRange


class WorkbenchPeriodStat(BaseModel):
    count: int
    amount: Money


class WorkbenchPeriodStats(BaseModel):
    day: WorkbenchPeriodStat
    week: WorkbenchPeriodStat
    month: WorkbenchPeriodStat


class WorkbenchTrendItem(BaseModel):
    month: str
    count: int
    amount: Money


class WorkbenchPersonRow(BaseModel):
    user_id: int | None
    name: str
    group_id: int | None
    group_name: str | None
    day: WorkbenchPeriodStat
    week: WorkbenchPeriodStat
    month: WorkbenchPeriodStat


class WorkbenchPeopleGroup(BaseModel):
    id: int | None
    name: str
    is_ungrouped: bool
    totals: WorkbenchPeriodStats
    rows: list[WorkbenchPersonRow]


class WorkbenchPeople(BaseModel):
    show_groups: bool
    groups: list[WorkbenchPeopleGroup]
    all: list[WorkbenchPersonRow]


class WorkbenchBankRow(BaseModel):
    bank_branch_id: int | None
    bank_name: str | None
    institution_name: str
    day: WorkbenchPeriodStat
    week: WorkbenchPeriodStat
    month: WorkbenchPeriodStat


class WorkbenchSigningResponse(BaseModel):
    month: str
    is_current_month: bool
    scope: WorkbenchScope
    as_of: date
    periods: WorkbenchPeriods
    available_months: list[str]
    can_manage_groups: bool
    totals: WorkbenchPeriodStats
    trend: list[WorkbenchTrendItem]
    people: WorkbenchPeople
    banks: list[WorkbenchBankRow]


# ---------- 财务工作台 ----------


class WorkbenchReceivableSummary(BaseModel):
    total: Money
    paid: Money
    outstanding: Money
    paid_pct: WorkbenchPct


class WorkbenchPayableSummary(BaseModel):
    total: Money
    paid: Money
    outstanding: Money
    paid_pct: WorkbenchPct
    advance_subsidy_included: Money


class WorkbenchCompanyAdvanceSummary(BaseModel):
    amount: Money
    order_count: int
    people_count: int


class WorkbenchFinanceSummary(BaseModel):
    receivable: WorkbenchReceivableSummary
    payable: WorkbenchPayableSummary
    company_advance: WorkbenchCompanyAdvanceSummary


class WorkbenchMonthlyAdvanceItem(BaseModel):
    month: str
    order_count: int
    amount: Money


class WorkbenchCompanyAdvanceGroup(BaseModel):
    group_id: int | None
    group_name: str
    order_count: int
    people_count: int
    amount: Money


class WorkbenchCompanyAdvanceDetail(BaseModel):
    amount: Money
    order_count: int
    people_count: int
    groups: list[WorkbenchCompanyAdvanceGroup]


class WorkbenchBankReceivable(BaseModel):
    branch_id: int | None
    bank_name: str | None
    institution_name: str
    total: Money
    paid: Money
    outstanding: Money
    paid_pct: WorkbenchPct


class WorkbenchEmployeePayable(BaseModel):
    employee_id: int | None
    name: str
    group_id: int | None
    group_name: str
    total: Money
    paid: Money
    outstanding: Money
    advance_subsidy: Money
    advance_order_count: int
    has_unpaid: bool
    has_advance_subsidy: bool


class WorkbenchFinanceResponse(BaseModel):
    month: str
    is_current_month: bool
    summary: WorkbenchFinanceSummary
    monthly_advances: list[WorkbenchMonthlyAdvanceItem]
    company_advance: WorkbenchCompanyAdvanceDetail
    bank_receivables: list[WorkbenchBankReceivable]
    employee_payables: list[WorkbenchEmployeePayable]


# ---------- 报单人分组 ----------


class WorkbenchGroupMember(BaseModel):
    id: int
    name: str


class WorkbenchGroupItem(BaseModel):
    id: int
    name: str
    sort_order: int
    members: list[WorkbenchGroupMember]


class WorkbenchGroupCandidate(BaseModel):
    id: int
    name: str
    group_id: int | None
    group_name: str | None


class WorkbenchGroupsResponse(BaseModel):
    groups: list[WorkbenchGroupItem]
    candidates: list[WorkbenchGroupCandidate]


def _clean_name(value: object) -> str:
    if not isinstance(value, str):
        raise ValueError("分组名称不能为空")
    name = value.strip()
    if not name:
        raise ValueError("分组名称不能为空")
    if len(name) > NAME_MAX_LENGTH:
        raise ValueError(f"分组名称不能超过 {NAME_MAX_LENGTH} 个字符")
    if "\x00" in name:
        # PostgreSQL text 不接受 NUL；入口统一 422，避免写库时 DataError 变成 500。
        raise ValueError("分组名称不能包含空字符")
    try:
        name.encode("utf-8")
    except UnicodeEncodeError:
        raise ValueError("分组名称包含不支持的字符") from None
    return name


def _clean_member_ids(value: object) -> list[int]:
    if not isinstance(value, list):
        raise ValueError("成员列表格式不正确")
    cleaned: list[int] = []
    seen: set[int] = set()
    for item in value:
        if isinstance(item, bool) or not isinstance(item, int) or not 1 <= item <= _DB_ID_MAX:
            raise ValueError("成员 ID 格式不正确")
        if item in seen:
            raise ValueError("成员不能重复")
        seen.add(item)
        cleaned.append(item)
    return cleaned


class _WorkbenchGroupPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    member_ids: list[int]

    @field_validator("name", mode="before")
    @classmethod
    def _validate_name(cls, value: object) -> str:
        return _clean_name(value)

    @field_validator("member_ids", mode="before")
    @classmethod
    def _validate_member_ids(cls, value: object) -> list[int]:
        return _clean_member_ids(value)


class WorkbenchGroupCreate(_WorkbenchGroupPayload):
    member_ids: list[int] = Field(default_factory=list)


class WorkbenchGroupUpdate(_WorkbenchGroupPayload):
    pass
