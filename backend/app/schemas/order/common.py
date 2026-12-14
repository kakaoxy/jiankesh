"""订单域公共契约：枚举字面量、请求基类与公共字段清洗。"""

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

Stage = Literal["dispatch", "sign", "approval", "disbursed", "done", "cancelled"]
# 小程序阶段键（D24/§4.7）：与 stage 不同，审批阶段按结果与业务确认状态拆分。
Phase = Literal[
    "dispatch",
    "sign",
    "approval_unapproved",
    "approval_approved",
    "pending_disbursement",
    "disbursed",
    "done",
    "cancelled",
]
BusinessConfirm = Literal["pending", "confirmed", "rejected"]
ApprovalResult = Literal["pending", "approved", "rejected"]
LoanMethod = Literal["组合贷", "商贷", "公积金"]
LoanCount = Literal["首套", "二套"]
Marriage = Literal["已婚", "未婚", "离异"]
WorkType = Literal["上班族", "企业主", "灵活就业", "其他"]
Supervision = Literal["暂不确定", "不监管", "纯监管", "带押过户"]
SupervisionAgency = Literal["置业担保", "同策", "其他"]
DisbursementCondition = Literal["收件收据放款", "新产证放款"]
SalesPolicySide = Literal["pub", "pri"]
SalesPolicyMode = Literal["amount", "ratio"]


# T# 演示数据：允许 139****7712 这类脱敏号；生产真实号仍走严格分支。
# 前端对应 frontend/src/lib/orders/order-no.ts，修改时需同步（含固话/15 位身份证兼容）。
_PHONE_RE = re.compile(r"^(?:1[3-9]\d{9}|0\d{2,3}\d{7,8}|1[3-9]\d\*{4}\d{4})$")
_ID_CARD_RE = re.compile(r"^(?:\d{15}|\d{17}[\dXx]|\d{3}\*{6,}\d{4})$")


def _clean_phone(value: str | None) -> str | None:
    if value is None:
        return None
    phone = re.sub(r"[\s-]", "", value)
    if phone and not _PHONE_RE.fullmatch(phone):
        raise ValueError("手机号或座机号格式不正确")
    return phone or None


def _clean_id_card(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip().upper()
    if not value:
        return None
    if not _ID_CARD_RE.fullmatch(value):
        raise ValueError("证件号码格式不正确")
    return value


class OrderRequest(BaseModel):
    """订单写请求基类：拒绝未知字段，自动去首尾空格。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _validate_supervision_fields(
    supervision: str | None,
    agency: str | None,
    agency_name: str | None,
) -> None:
    requires_agency = supervision in ("纯监管", "带押过户")
    if requires_agency and agency is None:
        raise ValueError(f"监管情况为{supervision}时必须选择监管机构")
    if agency is not None and not requires_agency:
        raise ValueError("监管机构仅在监管情况为纯监管或带押过户时填写")
    if agency == "其他" and not agency_name:
        raise ValueError("监管机构为其他时必须填写机构名称")


def _iso_cn(value: datetime) -> str:
    from zoneinfo import ZoneInfo

    localized = value.replace(tzinfo=ZoneInfo("UTC")) if value.tzinfo is None else value
    return localized.astimezone(ZoneInfo("Asia/Shanghai")).isoformat(timespec="seconds")
