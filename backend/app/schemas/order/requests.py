"""订单写请求契约：报单、派单、签单确认、审批、业务确认、放款与终止。"""

import datetime as dt
import re
from datetime import date, time
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator

from app.schemas.order.common import (
    DisbursementCondition,
    LoanCount,
    LoanMethod,
    Marriage,
    OrderRequest,
    SalesPolicySide,
    Supervision,
    SupervisionAgency,
    WorkType,
    _clean_id_card,
    _clean_phone,
    _validate_supervision_agency,
    _validate_supervision_agency_name,
)


class OrderCreate(OrderRequest):
    """新建预约单（报单）。销售人默认当前登录人，可指定其他有报单权限的员工。"""

    appointment_date: date
    appointment_time: time
    # 064：报单时签单地址必填，2–200 字与派单/签单确认同值；基类已去首尾空格。
    appointment_address: str = Field(min_length=2, max_length=200)
    sales_id: int | None = Field(None, ge=1)
    customer_name: str | None = Field(None, min_length=2, max_length=50)
    customer_phone: str | None = Field(None, max_length=20)
    customer_id_card: str | None = Field(None, max_length=32)
    marriage: Marriage | None = None
    work_type: WorkType | None = None
    special_note: str | None = Field(None, max_length=500)
    store_id: int = Field(ge=1)
    store_name: str | None = Field(None, max_length=30)
    agent_id: int | None = Field(None, ge=1)
    agent_name: str | None = Field(None, max_length=20)
    contract_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    loan_method: LoanMethod | None = None
    loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    commercial_loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    fund_loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    loan_count: LoanCount | None = None
    multi_child: bool = False
    intention_bank_id: int | None = Field(None, ge=1)
    intention_bank_name: str | None = Field(None, max_length=100)
    intention_bank_short: str | None = Field(None, max_length=20)
    merchant_policy: str | None = Field(None, max_length=200)
    supervision: Supervision | None = None
    supervision_agency: SupervisionAgency | None = Field(None, validate_default=True)
    supervision_agency_name: str | None = Field(None, max_length=50, validate_default=True)
    follow_up_id: int | None = Field(None, ge=1)
    receiver_id: int | None = Field(None, ge=1)

    _phone = field_validator("customer_phone")(_clean_phone)
    _id_card = field_validator("customer_id_card")(_clean_id_card)

    @field_validator("customer_name", mode="before")
    @classmethod
    def _blank_name_to_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("loan_amount", mode="after")
    @classmethod
    def _validate_loan_amount(cls, value: Decimal | None, info: ValidationInfo) -> Decimal | None:
        contract_amount = info.data.get("contract_amount")
        if (
            value is not None
            and contract_amount is not None
            and contract_amount > 0
            and value > contract_amount
        ):
            raise ValueError("按揭金额不能大于合同价")
        return value

    @field_validator("supervision_agency", mode="after")
    @classmethod
    def _validate_agency(
        cls, value: SupervisionAgency | None, info: ValidationInfo
    ) -> SupervisionAgency | None:
        _validate_supervision_agency(info.data.get("supervision"), value)
        return value

    @field_validator("supervision_agency_name", mode="after")
    @classmethod
    def _validate_agency_name(cls, value: str | None, info: ValidationInfo) -> str | None:
        _validate_supervision_agency_name(info.data.get("supervision_agency"), value)
        return value


class OrderDispatch(OrderRequest):
    """派单（配单）：机构、信贷员、跟单人必填；派单页可修正贷款方式与拆分金额。

    贷款方式/金额留空表示沿用订单现值；签单确认仍会按最终商贷金额重算政策。
    """

    bank_branch_id: int = Field(ge=1)
    officer_id: int = Field(ge=1)
    follow_up_id: int = Field(ge=1)
    receiver_id: int | None = Field(None, ge=1)
    supervision: Supervision | None = None
    supervision_agency: SupervisionAgency | None = Field(None, validate_default=True)
    supervision_agency_name: str | None = Field(None, max_length=50, validate_default=True)
    appointment_date: date | None = None
    appointment_time: time | None = None
    # 字段清单-配单.md：派单时签单地址必填且 ≥2 字，与签单确认的 sign_address 同值。
    appointment_address: str | None = Field(None, min_length=2, max_length=200)
    sales_id: int | None = Field(None, ge=1)
    loan_method: LoanMethod | None = None
    commercial_loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    fund_loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)

    @field_validator("supervision_agency", mode="after")
    @classmethod
    def _validate_agency(
        cls, value: SupervisionAgency | None, info: ValidationInfo
    ) -> SupervisionAgency | None:
        _validate_supervision_agency(info.data.get("supervision"), value)
        return value

    @field_validator("supervision_agency_name", mode="after")
    @classmethod
    def _validate_agency_name(cls, value: str | None, info: ValidationInfo) -> str | None:
        _validate_supervision_agency_name(info.data.get("supervision_agency"), value)
        return value


class OrderSignConfirm(OrderRequest):
    """签单确认：校验必填、生成编号、写政策快照并同步创建财务订单。"""

    sign_date: date
    sign_address: str = Field(min_length=2, max_length=200)
    # 029：物业地址为按揭房屋所在地址，与签单地址（本次签约地点）区分；签单确认必填。
    property_address: str = Field(min_length=2, max_length=200)
    order_no: str | None = Field(None, max_length=20)
    contract_amount: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=2)
    loan_method: LoanMethod
    loan_amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    commercial_loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    fund_loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    loan_count: LoanCount
    customer_name: str = Field(min_length=2, max_length=50)
    customer_phone: str | None = Field(None, max_length=20)
    customer_id_card: str | None = Field(None, max_length=32)
    marriage: Marriage | None = None
    work_type: WorkType | None = None
    special_note: str | None = Field(None, max_length=500)
    bank_branch_id: int | None = Field(None, ge=1)
    officer_id: int | None = Field(None, ge=1)
    store_id: int | None = Field(None, ge=1)
    agent_id: int | None = Field(None, ge=1)
    sales_id: int | None = Field(None, ge=1)
    sales_policy_side: SalesPolicySide
    sales_stage_applied: bool = False
    sales_special_applied: bool = False
    sales_policy: str | None = Field(None, max_length=200)
    supervision: Supervision
    supervision_agency: SupervisionAgency | None = Field(None, validate_default=True)
    supervision_agency_name: str | None = Field(None, max_length=50, validate_default=True)
    has_cost: bool
    cost_amount: Decimal | None = Field(
        None, max_digits=12, decimal_places=2, validate_default=True
    )
    cost_note: str | None = Field(None, max_length=200)
    multi_child: bool | None = None

    _phone = field_validator("customer_phone")(_clean_phone)
    _id_card = field_validator("customer_id_card")(_clean_id_card)

    @field_validator("order_no", mode="before")
    @classmethod
    def _normalize_order_no(cls, value: Any) -> Any:
        if isinstance(value, str):
            value = value.strip().upper()
            return value or None
        return value

    @field_validator("order_no")
    @classmethod
    def _validate_order_no(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not re.fullmatch(r"JK\d{9,}", value) or int(value[8:]) <= 0:
            raise ValueError("订单编号格式不正确，应为 JK+签单年月+至少 3 位序号")
        return value

    @field_validator("special_note", mode="before")
    @classmethod
    def _blank_note_to_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("supervision", mode="after")
    @classmethod
    def _validate_sign_supervision(cls, value: Supervision) -> Supervision:
        if value == "暂不确定":
            raise ValueError("签单确认需选择不监管/纯监管/带押过户")
        return value

    @field_validator("supervision_agency", mode="after")
    @classmethod
    def _validate_agency(
        cls, value: SupervisionAgency | None, info: ValidationInfo
    ) -> SupervisionAgency | None:
        _validate_supervision_agency(info.data.get("supervision"), value)
        return value

    @field_validator("supervision_agency_name", mode="after")
    @classmethod
    def _validate_agency_name(cls, value: str | None, info: ValidationInfo) -> str | None:
        _validate_supervision_agency_name(info.data.get("supervision_agency"), value)
        return value

    @field_validator("cost_amount", mode="after")
    @classmethod
    def _validate_cost_amount(cls, value: Decimal | None, info: ValidationInfo) -> Decimal | None:
        has_cost = info.data.get("has_cost")
        if has_cost is None:
            return value
        if has_cost:
            if value is None or value == 0:
                raise ValueError("有支出时成本金额不能为 0")
        elif value not in (None, Decimal("0")):
            raise ValueError("无支出时成本金额必须为 0")
        return value


class OrderSalesFieldsUpdate(OrderRequest):
    """销售详情页「买房情况/客户与资料」保存：字段均可选，按提交项局部更新。"""

    contract_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    loan_count: LoanCount | None = None
    multi_child: bool | None = None
    supervision: Supervision | None = None
    supervision_agency: SupervisionAgency | None = None
    supervision_agency_name: str | None = Field(None, max_length=50)
    customer_name: str | None = Field(None, min_length=2, max_length=50)
    customer_phone: str | None = Field(None, max_length=20)
    customer_id_card: str | None = Field(None, max_length=32)
    marriage: Marriage | None = None
    work_type: WorkType | None = None
    special_note: str | None = Field(None, max_length=500)

    _phone = field_validator("customer_phone")(_clean_phone)
    _id_card = field_validator("customer_id_card")(_clean_id_card)

    @field_validator("customer_name", mode="before")
    @classmethod
    def _blank_name_to_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value


class OrderSalesAllocationUpdate(OrderRequest):
    """销售人分配目标状态：报单人固定，第二销售人与贡献比例同时设置或同时清空。"""

    # 上限与 PostgreSQL INTEGER 列一致，越界按 422 字段错误返回（service 层仍兜底）。
    secondary_sales_id: int | None = Field(..., ge=1, le=2_147_483_647)
    contribution_percent: Decimal | None = Field(
        ...,
        ge=Decimal("0.01"),
        le=Decimal("99.99"),
        max_digits=5,
        decimal_places=2,
    )

    @field_validator("contribution_percent", mode="after")
    @classmethod
    def _validate_pair(cls, value: Decimal | None, info: ValidationInfo) -> Decimal | None:
        """配对校验挂在比例字段上：422 的 fieldErrors 才能定位到 contribution_percent 控件。"""
        if "secondary_sales_id" not in info.data:
            return value
        if (info.data["secondary_sales_id"] is None) != (value is None):
            raise ValueError("第二销售人和贡献比例必须同时填写或同时为空")
        return value


class OrderCancelRequest(OrderRequest):
    """取消/作废订单：原因必填，长度与模型 cancel_reason 对齐。"""

    reason: str = Field(min_length=2, max_length=200)

    @field_validator("reason", mode="before")
    @classmethod
    def _strip_reason(cls, value: Any) -> Any:
        """去首尾空格后再走长度约束，避免纯空格绕过服务端校验。"""
        return value.strip() if isinstance(value, str) else value


class OrderApproval(OrderRequest):
    """审批登记：通过时审批银行、金额与放款条件必填；金额可为 0。"""

    approval_date: date
    approval_result: Literal["approved", "rejected"]
    # 直接落库 int4 列，上限与 PostgreSQL INTEGER 一致，避免越界 500。
    approval_bank_branch_id: int | None = Field(None, ge=1, le=2_147_483_647)
    approval_bank_name: str | None = Field(None, max_length=50, validate_default=True)
    approval_bank_short: str | None = Field(None, max_length=20)
    approval_amount: Decimal | None = Field(
        None, ge=0, max_digits=14, decimal_places=2, validate_default=True
    )
    approval_commercial_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    approval_fund_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    disbursement_condition: DisbursementCondition | None = Field(None, validate_default=True)
    approval_note: str | None = Field(None, max_length=200)

    @field_validator("approval_bank_name", mode="after")
    @classmethod
    def _validate_approval_bank_name(cls, value: str | None, info: ValidationInfo) -> str | None:
        if info.data.get("approval_result") == "approved" and not value:
            raise ValueError("审批通过时审批银行必填")
        return value

    @field_validator("approval_amount", mode="after")
    @classmethod
    def _validate_approval_amount(
        cls, value: Decimal | None, info: ValidationInfo
    ) -> Decimal | None:
        if info.data.get("approval_result") == "approved":
            if value is None:
                raise ValueError("审批通过时审批金额必填")
            if value <= 0:
                raise ValueError("审批通过时审批金额必须大于 0")
        return value

    @field_validator("disbursement_condition", mode="after")
    @classmethod
    def _validate_disbursement_condition(
        cls, value: DisbursementCondition | None, info: ValidationInfo
    ) -> DisbursementCondition | None:
        if info.data.get("approval_result") == "approved" and value is None:
            raise ValueError("审批通过时放款条件必填")
        return value


class OrderBusinessConfirm(OrderRequest):
    """销售业务确认：确认时对接经纪人必填，可由销售在此补充/更换；驳回必须填写原因。"""

    result: Literal["confirmed", "rejected", "pending"]
    reason: str | None = Field(None, max_length=200, validate_default=True)
    agent_id: int | None = Field(None, ge=1, description="对接经纪人；业务确认时可补充或更换")

    @field_validator("reason", mode="before")
    @classmethod
    def _strip_reason(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @field_validator("reason", mode="after")
    @classmethod
    def _validate_reason(cls, value: str | None, info: ValidationInfo) -> str | None:
        if info.data.get("result") == "rejected" and not value:
            raise ValueError("驳回时必须填写原因")
        return value


class OrderDisbursement(OrderRequest):
    """放款登记：金额必须大于 0；允许与审批金额不一致，须勾选已核对。"""

    disbursement_date: date
    disbursement_amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    disbursement_commercial_amount: Decimal | None = Field(
        None, ge=0, max_digits=14, decimal_places=2
    )
    disbursement_fund_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    amount_consistent: bool = Field(description="已核对放款金额与审批金额（可不同），必须为 true")
    disbursement_note: str | None = Field(None, max_length=200)


class OrderReassignmentCreate(OrderRequest):
    """已签单订单改派申请。"""

    to_branch_id: int = Field(ge=1)
    to_officer_id: int = Field(ge=1)
    reason: str = Field(min_length=2, max_length=200)

    @field_validator("reason", mode="before")
    @classmethod
    def _strip_reason(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class OrderReassignmentReview(OrderRequest):
    """改派审批：通过或驳回，备注选填。"""

    note: str | None = Field(None, max_length=500)


class TransferMaintenanceUpdate(BaseModel):
    """保存单组日期；`date=null` 表示清空（状态按剩余材料回退）。"""

    model_config = ConfigDict(extra="forbid")

    date: dt.date | None = None
