"""合作银行演示数据的强类型定义（spec 002 §10）。"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

SHANGHAI = ZoneInfo("Asia/Shanghai")


def _recent_created(days_ago: int) -> datetime:
    local_date = datetime.now(SHANGHAI).date() - timedelta(days=days_ago)
    return datetime.combine(local_date, time(9, 20), tzinfo=SHANGHAI)


def _dt(year: int, month: int, day: int, hour: int = 10, minute: int = 0) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=SHANGHAI)


@dataclass(frozen=True)
class BankSeed:
    short_name: str
    name: str
    status: str
    remark: str | None
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class BranchSeed:
    bank_short_name: str
    name: str
    full_name: str
    level: str
    city: str
    district: str
    address: str
    phone: str
    contact_department: str | None
    contact_name: str | None
    status: str
    sort_order: int
    created_at: datetime
    created_by_name: str
    updated_at: datetime
    remark: str | None = None


@dataclass(frozen=True)
class PolicySeed:
    bank_short_name: str
    branch_name: str
    version_no: int
    pub_rate: Decimal | None
    pri_rate: Decimal | None
    sub_rate: Decimal | None
    company_pub_rate: Decimal | None
    company_pri_rate: Decimal | None
    company_sub_rate: Decimal | None
    stage_mode: str | None
    stage_value: Decimal | None
    stage_note: str | None
    special_mode: str | None
    special_value: Decimal | None
    special_note: str | None
    effective_from: date
    effective_to: date | None
    is_current: bool
    change_note: str | None
    published_by_name: str
    published_at: datetime


@dataclass(frozen=True)
class OfficerSeed:
    bank_short_name: str
    branch_name: str
    name: str
    phone: str
    other_contact: str | None
    status: str
    leave_date: date | None
    remark: str | None
    created_at: datetime
    updated_at: datetime
