"""合作银行与政策契约的基础类型：状态字面量、上海时区与字段校验/序列化辅助。"""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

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
