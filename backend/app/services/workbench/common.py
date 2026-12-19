"""工作台公共口径：月份窗口、期间统计、金额舍入与近 6 月序列。"""

from __future__ import annotations

import calendar
import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from app.core.errors import AppError
from app.schemas.workbench import (
    WorkbenchPeriodRange,
    WorkbenchPeriods,
    WorkbenchPeriodStat,
    WorkbenchPeriodStats,
)

ZERO = Decimal("0")
CENT = Decimal("0.01")
TENTH = Decimal("0.1")
CODE_INPUT_INVALID = 42201
MSG_MONTH_INVALID = "月份格式不正确，应为 YYYY-MM"
MSG_MONTH_FUTURE = "不能查询未来月份"
MSG_MONTH_OUT_OF_RANGE = "月份超出可查询范围"
MIN_QUERYABLE_MONTH = "0001-06"

_MONTH_PATTERN = re.compile(r"^([0-9]{4})-(0[1-9]|1[0-2])$")


def q2(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def paid_pct_decimal(paid: Decimal, total: Decimal) -> Decimal:
    """收款 / 付款进度：保留 1 位小数的 Decimal，总额 0 返回 0.0。"""
    if total <= 0:
        return Decimal("0.0")
    return (paid * Decimal("100") / total).quantize(TENTH, rounding=ROUND_HALF_UP)


def _month_error(message: str) -> AppError:
    return AppError(
        message,
        code=CODE_INPUT_INVALID,
        status_code=422,
        field_errors={"month": message},
    )


def month_key(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def _month_last_day(year: int, month: int) -> date:
    return date(year, month, calendar.monthrange(year, month)[1])


@dataclass(frozen=True, slots=True)
class MonthSpan:
    key: str
    start: date
    end: date
    end_exclusive: date


def month_span(year: int, month: int) -> MonthSpan:
    start = date(year, month, 1)
    next_year, next_month = shift_month(year, month, 1)
    return MonthSpan(
        key=month_key(year, month),
        start=start,
        end=_month_last_day(year, month),
        end_exclusive=date(next_year, next_month, 1),
    )


def six_month_spans(year: int, month: int) -> list[MonthSpan]:
    """以所选月为最后一个月，向前共 6 个自然月（升序）。"""
    spans: list[MonthSpan] = []
    for delta in range(-5, 1):
        y, m = shift_month(year, month, delta)
        spans.append(month_span(y, m))
    return spans


@dataclass(frozen=True, slots=True)
class MonthWindow:
    month: str
    year: int
    month_num: int
    start: date
    end: date
    end_exclusive: date
    as_of: date
    week_start: date
    is_current_month: bool
    today: date


def resolve_month(raw: str | None, *, today: date) -> MonthWindow:
    """解析 month=YYYY-MM；省略取当前业务月，非法或未来月统一 422 + fieldErrors.month。"""
    if raw is None:
        year, month_num = today.year, today.month
    else:
        match = _MONTH_PATTERN.fullmatch(raw)
        if match is None:
            raise _month_error(MSG_MONTH_INVALID)
        year, month_num = int(match.group(1)), int(match.group(2))
        if year < 1:
            raise _month_error(MSG_MONTH_INVALID)
        if (year, month_num) > (today.year, today.month):
            raise _month_error(MSG_MONTH_FUTURE)
        # 趋势固定返回近 6 个自然月；月号低于 0001-06 时向前取 6 个月会构造
        # year=0 并触发 ValueError（500），入口统一按超出可查询范围 422。
        if (year, month_num) < (1, 6):
            raise _month_error(MSG_MONTH_OUT_OF_RANGE)
    span = month_span(year, month_num)
    is_current = (year, month_num) == (today.year, today.month)
    as_of = today if is_current else span.end
    return MonthWindow(
        month=span.key,
        year=year,
        month_num=month_num,
        start=span.start,
        end=span.end,
        end_exclusive=span.end_exclusive,
        as_of=as_of,
        week_start=as_of - timedelta(days=as_of.weekday()),
        is_current_month=is_current,
        today=today,
    )


def periods_of(window: MonthWindow) -> WorkbenchPeriods:
    return WorkbenchPeriods(
        day=WorkbenchPeriodRange(start=window.as_of, end=window.as_of),
        week=WorkbenchPeriodRange(start=window.week_start, end=window.as_of),
        month=WorkbenchPeriodRange(start=window.start, end=window.as_of),
    )


def period_hits(sign_date: date, window: MonthWindow) -> tuple[bool, bool, bool]:
    """返回 (day, week, month) 三个统计窗口是否命中。"""
    return (
        sign_date == window.as_of,
        window.week_start <= sign_date <= window.as_of,
        window.start <= sign_date <= window.as_of,
    )


@dataclass
class StatAccumulator:
    count: int = 0
    amount: Decimal = ZERO

    def add(self, count: int, amount: Decimal) -> None:
        self.count += count
        self.amount += amount

    def merge(self, other: StatAccumulator) -> None:
        self.count += other.count
        self.amount += other.amount

    def to_schema(self) -> WorkbenchPeriodStat:
        return WorkbenchPeriodStat(count=self.count, amount=q2(self.amount))


@dataclass
class PeriodAccumulator:
    day: StatAccumulator = field(default_factory=StatAccumulator)
    week: StatAccumulator = field(default_factory=StatAccumulator)
    month: StatAccumulator = field(default_factory=StatAccumulator)

    def add(
        self,
        hits: tuple[bool, bool, bool],
        *,
        count: int,
        amount: Decimal,
    ) -> None:
        day_hit, week_hit, month_hit = hits
        if day_hit:
            self.day.add(count, amount)
        if week_hit:
            self.week.add(count, amount)
        if month_hit:
            self.month.add(count, amount)

    def merge(self, other: PeriodAccumulator) -> None:
        self.day.merge(other.day)
        self.week.merge(other.week)
        self.month.merge(other.month)

    def to_schema(self) -> WorkbenchPeriodStats:
        return WorkbenchPeriodStats(
            day=self.day.to_schema(),
            week=self.week.to_schema(),
            month=self.month.to_schema(),
        )
