"""按揭订单域 Pydantic 契约（spec 007 §12.3）。

请求 `extra="forbid"`；金额 Decimal、日期 Date、月份枚举用 Literal；
响应统一 snake_case，金额/日期/时间按前端现有格式序列化。
"""

import datetime as dt
import re
from datetime import date, datetime, time
from decimal import Decimal
from typing import Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)

from app.core.attachments import AttachmentCategory, AttachmentStage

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


class OrderCreate(OrderRequest):
    """新建预约单（报单）。销售人默认当前登录人，可指定其他有报单权限的员工。"""

    appointment_date: date
    appointment_time: time
    appointment_address: str | None = Field(None, max_length=200)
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
    supervision_agency: SupervisionAgency | None = None
    supervision_agency_name: str | None = Field(None, max_length=50)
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

    @model_validator(mode="after")
    def _validate_amounts(self) -> "OrderCreate":
        if (
            self.contract_amount is not None
            and self.loan_amount is not None
            and self.contract_amount > 0
            and self.loan_amount > self.contract_amount
        ):
            raise ValueError("按揭金额不能大于合同价")
        _validate_supervision_fields(
            self.supervision, self.supervision_agency, self.supervision_agency_name
        )
        return self


class OrderDispatch(OrderRequest):
    """派单（配单）：机构、信贷员、跟单人必填；派单页可修正贷款方式与拆分金额。

    贷款方式/金额留空表示沿用订单现值；签单确认仍会按最终商贷金额重算政策。
    """

    bank_branch_id: int = Field(ge=1)
    officer_id: int = Field(ge=1)
    follow_up_id: int = Field(ge=1)
    receiver_id: int | None = Field(None, ge=1)
    supervision: Supervision | None = None
    supervision_agency: SupervisionAgency | None = None
    supervision_agency_name: str | None = Field(None, max_length=50)
    appointment_date: date | None = None
    appointment_time: time | None = None
    # 字段清单-配单.md：派单时签单地址必填且 ≥2 字，与签单确认的 sign_address 同值。
    appointment_address: str | None = Field(None, min_length=2, max_length=200)
    sales_id: int | None = Field(None, ge=1)
    loan_method: LoanMethod | None = None
    commercial_loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    fund_loan_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)

    @model_validator(mode="after")
    def _validate_supervision(self) -> "OrderDispatch":
        _validate_supervision_fields(
            self.supervision, self.supervision_agency, self.supervision_agency_name
        )
        return self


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
    sales_pub_subsidy: bool = False
    sales_stage_applied: bool = False
    sales_special_applied: bool = False
    sales_policy: str | None = Field(None, max_length=200)
    supervision: Supervision
    supervision_agency: SupervisionAgency | None = None
    supervision_agency_name: str | None = Field(None, max_length=50)
    has_cost: bool
    cost_amount: Decimal | None = Field(None, max_digits=12, decimal_places=2)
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

    @model_validator(mode="after")
    def _validate_sign(self) -> "OrderSignConfirm":
        if self.supervision == "暂不确定":
            raise ValueError("签单确认需选择不监管/纯监管/带押过户")
        _validate_supervision_fields(
            self.supervision, self.supervision_agency, self.supervision_agency_name
        )
        if self.has_cost:
            if self.cost_amount is None or self.cost_amount == 0:
                raise ValueError("有支出时成本金额不能为 0")
        elif self.cost_amount not in (None, Decimal("0")):
            raise ValueError("无支出时成本金额必须为 0")
        return self


class OrderNumberPreview(BaseModel):
    """订单编号建议值：只读预览，提交时以事务内校验为准。"""

    order_no: str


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
    approval_bank_branch_id: int | None = Field(None, ge=1)
    approval_bank_name: str | None = Field(None, max_length=50)
    approval_bank_short: str | None = Field(None, max_length=20)
    approval_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    approval_commercial_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    approval_fund_amount: Decimal | None = Field(None, ge=0, max_digits=14, decimal_places=2)
    disbursement_condition: DisbursementCondition | None = None
    approval_note: str | None = Field(None, max_length=200)

    @model_validator(mode="after")
    def _validate_approval(self) -> "OrderApproval":
        if self.approval_result == "approved":
            if not self.approval_bank_name:
                raise ValueError("审批通过时审批银行必填")
            if self.approval_amount is None:
                raise ValueError("审批通过时审批金额必填")
            if self.approval_amount <= 0:
                raise ValueError("审批通过时审批金额必须大于 0")
            if self.disbursement_condition is None:
                raise ValueError("审批通过时放款条件必填")
        return self


class OrderBusinessConfirm(OrderRequest):
    """销售业务确认：确认时对接经纪人必填，可由销售在此补充/更换；驳回必须填写原因。"""

    result: Literal["confirmed", "rejected", "pending"]
    reason: str | None = Field(None, max_length=200)
    agent_id: int | None = Field(None, ge=1, description="对接经纪人；业务确认时可补充或更换")

    @field_validator("reason", mode="before")
    @classmethod
    def _strip_reason(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def _validate_reason(self) -> "OrderBusinessConfirm":
        if self.result == "rejected" and not self.reason:
            raise ValueError("驳回时必须填写原因")
        return self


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


class AttachmentResponse(BaseModel):
    """附件元数据；磁盘路径不下发，只用受权限保护的下载地址。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    order_id: int
    stage: AttachmentStage = Field(validation_alias="attachment_stage")
    category: AttachmentCategory
    original_name: str
    content_type: str
    size_bytes: int
    uploaded_by: int | None
    uploaded_by_name: str | None
    uploaded_at: datetime
    download_url: str = ""

    @field_serializer("uploaded_at", when_used="json")
    def _serialize_uploaded_at(self, value: datetime) -> str:
        return _iso_cn(value)


class AttachmentStageSummary(BaseModel):
    """某阶段下的资料数量；categories 只包含有数据的分类。"""

    stage: AttachmentStage
    total: int = 0
    categories: dict[str, int] = {}


class AttachmentSummaryResponse(BaseModel):
    """订单资料归档计数，供前端分组标题与空态使用。"""

    total: int = 0
    stages: list[AttachmentStageSummary] = []


MaintenanceGroupKey = Literal["transfer", "certificate", "release"]
MaintenanceState = Literal["done", "partial", "none"]


class TransferMaintenanceGroup(BaseModel):
    """过户资料维护单组：日期 + 该组每个资料位的最新附件 + 派生状态。"""

    key: MaintenanceGroupKey
    name: str
    state: MaintenanceState
    date: dt.date | None = None
    saved_at: datetime | None = None
    saved_by_name: str | None = None
    slots: dict[str, AttachmentResponse | None] = {}

    @field_serializer("date", when_used="json")
    def _serialize_date(self, value: dt.date | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer("saved_at", when_used="json")
    def _serialize_saved_at(self, value: datetime | None) -> str | None:
        return _iso_cn(value) if value else None


class TransferMaintenanceResponse(BaseModel):
    """过户资料维护快照：随订单详情返回，保存接口也返回整份快照。"""

    maintained_count: int = 0
    groups: list[TransferMaintenanceGroup] = []


class TransferMaintenanceUpdate(BaseModel):
    """保存单组日期；`date=null` 表示清空（状态按剩余材料回退）。"""

    model_config = ConfigDict(extra="forbid")

    date: dt.date | None = None


class OrderEventResponse(BaseModel):
    """时间线条目。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    event_type: str
    title: str
    description: str | None
    actor_id: int | None
    actor_name: str | None
    created_at: datetime

    @field_serializer("created_at", when_used="json")
    def _serialize_created_at(self, value: datetime) -> str:
        return _iso_cn(value)


class OrderReassignmentResponse(BaseModel):
    """改派申请记录。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    order_id: int
    from_branch_id: int | None
    from_branch_name: str | None
    from_officer_id: int | None
    from_officer_name: str | None
    to_branch_id: int
    to_branch_name: str
    to_officer_id: int
    to_officer_name: str
    reason: str
    status: Literal["pending", "approved", "rejected"]
    requested_by: int | None
    requested_by_name: str | None
    requested_at: datetime
    reviewed_by: int | None
    reviewed_by_name: str | None
    reviewed_at: datetime | None
    review_note: str | None

    @field_serializer("requested_at", "reviewed_at", when_used="json")
    def _serialize_times(self, value: datetime | None) -> str | None:
        return _iso_cn(value) if value else None


class OrderResponse(BaseModel):
    """订单详情/列表项；销售视图由服务端把敏感字段置空。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    appointment_no: str
    order_no: str | None
    stage: Stage
    business_confirm: BusinessConfirm
    appointment_date: date
    appointment_time: time | None
    appointment_address: str | None
    customer_name: str | None
    customer_phone: str | None
    customer_id_card: str | None
    marriage: Marriage | None
    work_type: WorkType | None
    special_note: str | None
    store_id: int | None
    store_name: str | None
    agent_id: int | None
    agent_name: str | None
    sales_id: int | None
    sales_name: str | None
    follow_up_id: int | None
    follow_up_name: str | None
    # D13：完整跟单人电话只对本人/管理员/跟单视角下发，前端负责脱敏展示。
    follow_up_phone: str | None = None
    receiver_id: int | None
    receiver_name: str | None
    contact_name: str | None
    contact_phone: str | None
    contract_amount: Decimal | None
    loan_method: LoanMethod | None
    loan_amount: Decimal | None
    commercial_loan_amount: Decimal | None
    fund_loan_amount: Decimal | None
    loan_count: LoanCount | None
    multi_child: bool
    intention_bank_id: int | None
    intention_bank_name: str | None
    intention_bank_short: str | None
    merchant_policy: str | None
    bank_branch_id: int | None
    bank_branch_name: str | None
    bank_full_name: str | None
    bank_short_name: str | None
    bank_id: int | None
    officer_id: int | None
    officer_name: str | None
    officer_phone: str | None
    sales_policy: str | None
    sales_policy_side: SalesPolicySide | None
    sales_policy_rate: Decimal | None
    sales_pub_subsidy: bool
    sales_pub_subsidy_rate: Decimal | None
    sales_stage_mode: SalesPolicyMode | None
    sales_stage_value: Decimal | None
    sales_special_mode: SalesPolicyMode | None
    sales_special_value: Decimal | None
    sales_policy_amount: Decimal | None
    sales_policy_version_no: int | None
    policy_snapshot: dict[str, Any] | None
    supervision: Supervision | None
    supervision_agency: SupervisionAgency | None
    supervision_agency_name: str | None
    has_cost: bool
    cost_amount: Decimal | None
    cost_note: str | None
    sign_date: date | None
    sign_time: time | None
    sign_address: str | None
    property_address: str | None
    approval_date: date | None
    approval_result: ApprovalResult
    approval_bank_branch_id: int | None
    approval_bank_name: str | None
    approval_bank_short: str | None
    approval_amount: Decimal | None
    approval_commercial_amount: Decimal | None
    approval_fund_amount: Decimal | None
    disbursement_condition: DisbursementCondition | None
    approval_note: str | None
    business_confirm_reason: str | None
    business_confirmed_by_name: str | None
    business_confirmed_at: datetime | None
    # 032 D4：销售个人结算确认标记（仅本人可写，不改变财务订单）。
    personal_settled_at: datetime | None
    personal_settled_by: int | None
    personal_settled_by_name: str | None
    disbursement_date: date | None
    disbursement_amount: Decimal | None
    disbursement_commercial_amount: Decimal | None
    disbursement_fund_amount: Decimal | None
    disbursement_note: str | None
    disbursed_at: datetime | None
    finance_order_no: str | None
    cancelled_at: datetime | None
    cancel_reason: str | None
    completed_at: datetime | None
    created_by_name: str | None
    created_at: datetime
    updated_at: datetime
    events: list[OrderEventResponse] = []
    attachments: list[AttachmentResponse] = []
    reassignments: list[OrderReassignmentResponse] = []
    transfer_maintenance: TransferMaintenanceResponse | None = None

    @field_serializer("appointment_time", "sign_time", when_used="json")
    def _serialize_time(self, value: time | None) -> str | None:
        return value.strftime("%H:%M") if value else None

    @field_serializer(
        "contract_amount",
        "loan_amount",
        "commercial_loan_amount",
        "fund_loan_amount",
        "cost_amount",
        "approval_amount",
        "approval_commercial_amount",
        "approval_fund_amount",
        "disbursement_amount",
        "disbursement_commercial_amount",
        "disbursement_fund_amount",
        "sales_policy_rate",
        "sales_pub_subsidy_rate",
        "sales_stage_value",
        "sales_special_value",
        "sales_policy_amount",
        when_used="json",
    )
    def _serialize_money(self, value: Decimal | None) -> str | None:
        return str(value) if value is not None else None

    @field_serializer(
        "appointment_date", "sign_date", "approval_date", "disbursement_date", when_used="json"
    )
    def _serialize_date(self, value: date | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer(
        "business_confirmed_at",
        "personal_settled_at",
        "disbursed_at",
        "cancelled_at",
        "completed_at",
        "created_at",
        "updated_at",
        when_used="json",
    )
    def _serialize_datetime(self, value: datetime | None) -> str | None:
        return _iso_cn(value) if value else None


class OrderListResponse(BaseModel):
    """分页列表。"""

    items: list[OrderResponse]
    total: int
    page: int
    page_size: int


class OrderOption(BaseModel):
    """看板筛选项：id 与名称配对，id 与列表筛选参数一致。"""

    id: int
    name: str


class OrderStatsResponse(BaseModel):
    """当前筛选范围内的订单看板统计；小程序首页所需月度/缺资料字段一并返回。"""

    total: int
    dispatch: int
    sign: int
    approval: int
    disbursed: int
    done: int
    cancelled: int
    pending_confirm: int
    pending_confirm_only: int
    rejected_confirm: int
    total_approved: Decimal
    signed_amount_30d: Decimal
    signed_count_30d: int
    banks: list[OrderOption]
    owners: list[OrderOption]
    earliest_dispatch_at: str | None = None
    # 032 §5.1/D18：小程序首页 KPI 与待办（scope 口径，见服务层说明）。
    sales_total: int = 0
    sales_month_count: int = 0
    sales_month_commercial: Decimal = Decimal("0")
    missing_materials: int = 0
    phase_counts: dict[str, int] = {}

    @field_serializer(
        "total_approved", "signed_amount_30d", "sales_month_commercial", when_used="json"
    )
    def _serialize_amounts(self, value: Decimal) -> str:
        return str(value)


class OrderFilter(BaseModel):
    """列表筛选条件；`scope=sales` 时服务端强制仅本人并裁剪敏感字段。"""

    model_config = ConfigDict(extra="forbid")

    stage: Stage | None = None
    phase: Phase | None = None
    tab: Literal["pending", "signed", "approval", "disbursed"] | None = None
    keyword: str | None = Field(None, max_length=64)
    bank_branch_id: int | None = Field(None, ge=1)
    follow_up_id: int | None = Field(None, ge=1)
    only_assigned: bool = False
    business_confirm: BusinessConfirm | None = None
    needs_confirm: bool = False
    scope: Literal["all", "sales"] | None = None
    page: int = Field(1, ge=1)
    page_size: int = Field(8, ge=1, le=100)


TAB_STAGE: dict[str, str] = {
    "pending": "dispatch",
    "signed": "sign",
    "approval": "approval",
    "disbursed": "disbursed",
}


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
