"""商户账本 Pydantic 契约（032 §6）：整单提交政策 + 支付流水只增 + 账本列表。"""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer

from app.schemas.order import ApprovalResult, BusinessConfirm, LoanMethod, Stage
from app.schemas.order.common import _iso_cn

AdjustDirection = Literal["increase", "decrease", "none"]
PaymentStatus = Literal["未支付", "部分支付", "已付清"]


class MerchantLedgerUpdate(BaseModel):
    """整单提交商户政策；未启用的阶段/特别金额与 none 方向金额按 0 落库。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    points_rate: Decimal = Field(
        default=Decimal("0"), ge=0, le=Decimal("1000"), max_digits=8, decimal_places=3
    )
    stage_enabled: bool = False
    stage_amount: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)
    special_enabled: bool = False
    special_amount: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)
    adjust_direction: AdjustDirection = "none"
    adjust_amount: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)


class MerchantLedgerPaymentCreate(BaseModel):
    """添加支付：金额 >0、最多 2 位小数，且不超过当前未付（未付为负时按 0 计）。"""

    model_config = ConfigDict(extra="forbid")

    pay_date: date
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)


class MerchantLedgerPaymentResponse(BaseModel):
    """支付流水只读视图。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    pay_date: date
    amount: Decimal
    created_at: datetime

    @field_serializer("pay_date", when_used="json")
    def _serialize_pay_date(self, value: date) -> str:
        return value.isoformat()

    @field_serializer("amount", when_used="json")
    def _serialize_amount(self, value: Decimal) -> str:
        return str(value)

    @field_serializer("created_at", when_used="json")
    def _serialize_created_at(self, value: datetime) -> str:
        return _iso_cn(value)


class MerchantLedgerLogResponse(BaseModel):
    """账本操作记录；动作词表见 032 §5.4。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    actor_name: str | None
    action: str
    detail: str | None
    created_at: datetime

    @field_serializer("created_at", when_used="json")
    def _serialize_created_at(self, value: datetime) -> str:
        return _iso_cn(value)


class MerchantLedgerResponse(BaseModel):
    """按单商户账本：政策字段 + 派生应付/已付/未付 + 支付流水 + 操作记录。"""

    order_id: int
    owner_id: int | None
    points_rate: Decimal
    stage_enabled: bool
    stage_amount: Decimal
    special_enabled: bool
    special_amount: Decimal
    adjust_direction: AdjustDirection
    adjust_amount: Decimal
    payable: Decimal
    paid: Decimal
    unpaid: Decimal
    payment_status: PaymentStatus
    has_policy: bool = False
    payments: list[MerchantLedgerPaymentResponse] = []
    logs: list[MerchantLedgerLogResponse] = []
    updated_at: datetime | None = None

    @field_serializer(
        "points_rate",
        "stage_amount",
        "special_amount",
        "adjust_amount",
        "payable",
        "paid",
        "unpaid",
        when_used="json",
    )
    def _serialize_money(self, value: Decimal) -> str:
        return str(value)

    @field_serializer("updated_at", when_used="json")
    def _serialize_updated_at(self, value: datetime | None) -> str | None:
        return _iso_cn(value) if value else None


class MerchantLedgerListItem(BaseModel):
    """账本列表项（§5.8）：订单展示字段 + 内嵌本人账本；姓名按销售视图脱敏。"""

    order_id: int
    order_no: str | None
    customer_name: str | None
    store_name: str | None
    bank_short_name: str | None
    loan_method: LoanMethod | None
    commercial_loan_amount: Decimal | None
    stage: Stage
    approval_result: ApprovalResult
    business_confirm: BusinessConfirm
    approval_date: date | None
    disbursement_date: date | None
    # 账本最近更新时间：列表按它倒序，前端卡片脚注同用。
    updated_at: datetime
    ledger: MerchantLedgerResponse

    @field_serializer("commercial_loan_amount", when_used="json")
    def _serialize_money(self, value: Decimal | None) -> str | None:
        return str(value) if value is not None else None

    @field_serializer("approval_date", "disbursement_date", when_used="json")
    def _serialize_dates(self, value: date | None) -> str | None:
        return value.isoformat() if value else None

    @field_serializer("updated_at", when_used="json")
    def _serialize_updated_at(self, value: datetime) -> str:
        return _iso_cn(value)


class MerchantLedgerSummary(BaseModel):
    """账本全量汇总（§5.8-3）：恒为全部账本口径，不受分页影响。"""

    payable: Decimal
    paid: Decimal
    unpaid: Decimal
    count: int
    paid_count: int
    partial_count: int
    unpaid_count: int

    @field_serializer("payable", "paid", "unpaid", when_used="json")
    def _serialize_money(self, value: Decimal) -> str:
        return str(value)


class MerchantLedgerListResponse(BaseModel):
    """商户账本分页列表 + 全量汇总；仅有账本记录的本人单。"""

    items: list[MerchantLedgerListItem]
    total: int
    page: int
    page_size: int
    summary: MerchantLedgerSummary
