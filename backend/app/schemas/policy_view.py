"""银行政策员工端裁剪视图契约（032 D12/D16）。

只下发员工端可见字段：银行简称 + 区域、版本、员工端返点、阶段/特别政策与档位数；
禁止包含公司端返点（company_*）与机构全称。
"""

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, field_serializer

PolicyValueMode = Literal["amount", "ratio"]


def _serialize_decimal(value: Decimal | None) -> str | None:
    """与银行名册一致：去掉尾零，输出普通十进制字符串。"""
    return format(value.normalize(), "f") if value is not None else None


class PolicyStageView(BaseModel):
    """阶段/特别政策值：金额模式单位元、比例模式单位‰。"""

    mode: PolicyValueMode | None = None
    value: Decimal | None = None
    note: str | None = None

    @field_serializer("value")
    def _serialize_value(self, value: Decimal | None) -> str | None:
        return _serialize_decimal(value)


class BankPolicyViewItem(BaseModel):
    """按机构逐卡的政策卡；branch_label 为区域（D16 不显示机构全称）。"""

    bank_short_name: str
    branch_label: str
    version_no: int
    effective_from: date
    pub_rate: Decimal | None
    pri_rate: Decimal | None
    sub_rate: Decimal | None
    stage: PolicyStageView
    special: PolicyStageView
    rate_tier_count: int = 0

    @field_serializer("pub_rate", "pri_rate", "sub_rate")
    def _serialize_rates(self, value: Decimal | None) -> str | None:
        return _serialize_decimal(value)

    @field_serializer("effective_from")
    def _serialize_effective_from(self, value: date) -> str:
        return value.isoformat()
