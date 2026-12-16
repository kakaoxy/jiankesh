"""财务订单模块契约的枚举字面量与序列化别名（049 §3/§5）。

所有 Decimal 金额/积分输出固定 2 位字符串；费率/比例输出去尾零字符串；
datetime 输出 ISO-8601 上海时区（+08:00），date 输出 YYYY-MM-DD。
"""

from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import PlainSerializer

SHANGHAI = ZoneInfo("Asia/Shanghai")
CENT = Decimal("0.01")

FinanceOrderTab = Literal["all", "wait_disburse", "todo", "partial", "done"]
FinanceOrderStatus = Literal["wait_disburse", "todo", "partial", "done"]
FinanceRiskFilter = Literal["all", "over", "soon", "clear"]
FinanceCostFilter = Literal["all", "has", "none"]
FinanceAdvanceFilter = Literal["all", "marked", "unmarked"]
FinanceExportScope = Literal["filtered", "selected"]
FinanceDueState = Literal["over", "soon", "later", "pending", "settled"]
FinanceGroupDueState = Literal["over", "soon", "none"]
FinanceReminderState = Literal["over", "soon"]
FinanceAdvanceMode = Literal["mark", "unmark"]
FinanceRecordKind = Literal["receipt", "payment"]
FinanceTimelineState = Literal["done", "today", "soon", "over", "pending"]
FinanceReminderKind = Literal["payable", "receivable"]
FinancePayableItemTag = Literal["垫付政策", "历史对公补贴"]

REMINDER_DAYS_MESSAGE = "请输入 1–180 的整数天数"


def _fmt_money(value: Decimal) -> str:
    return format(value.quantize(CENT, rounding=ROUND_HALF_UP), "f")


def _fmt_optional_money(value: Decimal | None) -> str | None:
    return None if value is None else _fmt_money(value)


def _fmt_rate(value: Decimal) -> str:
    return format(value.normalize(), "f")


def _fmt_optional_rate(value: Decimal | None) -> str | None:
    return None if value is None else _fmt_rate(value)


def _iso_shanghai(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(SHANGHAI).isoformat(timespec="seconds")


def _iso_optional(value: datetime | None) -> str | None:
    return None if value is None else _iso_shanghai(value)


Money = Annotated[Decimal, PlainSerializer(_fmt_money, return_type=str, when_used="json")]
OptMoney = Annotated[
    Decimal | None, PlainSerializer(_fmt_optional_money, return_type=str | None, when_used="json")
]
Rate = Annotated[Decimal, PlainSerializer(_fmt_rate, return_type=str, when_used="json")]
OptRate = Annotated[
    Decimal | None, PlainSerializer(_fmt_optional_rate, return_type=str | None, when_used="json")
]
CnDateTime = Annotated[datetime, PlainSerializer(_iso_shanghai, return_type=str, when_used="json")]
OptCnDateTime = Annotated[
    datetime | None, PlainSerializer(_iso_optional, return_type=str | None, when_used="json")
]
