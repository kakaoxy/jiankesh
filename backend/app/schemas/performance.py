"""绩效佣金契约：金额十进制字符串、日期/月使用 YYYY-MM，前端不自行计算业务值。"""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.finance_types import CnDateTime, Money, OptMoney, Rate

PerformanceRole = Literal["sales", "follower", "receptionist", "manager"]
PerformanceKind = Literal["new", "adjust"]


class PerformanceSalesTierOut(BaseModel):
    up_to_amount: OptMoney = None
    rate: Rate


class PerformanceEmployeeOption(BaseModel):
    value: str
    label: str
    roles: list[str]


class PerformanceFilterOption(BaseModel):
    value: str
    label: str


class PerformanceScope(BaseModel):
    min_month: str | None
    max_month: str | None
    receipt_batch_count: int


class PerformanceTabBadges(BaseModel):
    pending_orders: int
    settled_entries: int
    batches: int


class PerformanceKpis(BaseModel):
    pending_amount: Money
    pending_order_count: int
    pending_entry_count: int
    paid_amount: Money
    settle_count: int
    debt_amount: Money
    adjust_count: int
    unreceived_order_count: int


class PerformanceRuleHighlights(BaseModel):
    follower_threshold_amount: Money
    follower_fixed_amount: Money
    follower_over_rate: Rate
    receptionist_amount: Money
    manager_rate: Rate


class PerformancePointRow(BaseModel):
    person_id: int
    person_name: str
    month: str
    month_label: str
    base_amount: Money
    tier_rate: Rate | None
    point_label: str
    point_note: str
    original_rates: list[str]
    order_count: int
    pending_order_count: int
    pending_amount: Money
    settled_order_count: int
    original_settled_amount: Money
    adjustment_amount: Money
    has_adjustment: bool


class PerformanceOverviewResponse(BaseModel):
    scope: PerformanceScope
    tab_badges: PerformanceTabBadges
    kpis: PerformanceKpis
    employee_options: list[PerformanceEmployeeOption]
    month_options: list[PerformanceFilterOption]
    rows: list[PerformancePointRow]
    rule_highlights: PerformanceRuleHighlights | None
    selected_employee: int | None


class PerformancePendingRow(BaseModel):
    key: str
    order_id: int
    order_no: str
    sign_date: date
    person_id: int
    person_name: str
    role: PerformanceRole
    role_label: str
    month: str
    month_label: str
    rate_label: str
    point_text: str
    point_sub: str
    note: str | None
    sign_amount: Money
    pending_amount: Money
    batch_key: str | None
    batch_no: str | None
    batch_date: date | None
    bank_label: str | None


class PerformancePendingResponse(BaseModel):
    rows: list[PerformancePendingRow]
    row_count: int
    order_count: int
    employees: list[PerformanceEmployeeOption]
    months: list[PerformanceFilterOption]
    batches: list[PerformanceFilterOption]


class PerformancePreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    selected_keys: list[str]


class PerformanceSettlementConfirmRequest(PerformancePreviewRequest):
    preview_token: str


class PerformancePreviewGroup(BaseModel):
    person_id: int
    person_name: str
    role: PerformanceRole
    role_label: str
    month: str
    month_label: str
    kind: PerformanceKind
    kind_label: str
    rate_label: str
    count: int
    delta_amount: Money


class PerformancePreviewPerson(BaseModel):
    person_id: int
    person_name: str
    delta_amount: Money
    debt_before_amount: Money
    withheld_amount: Money
    paid_amount: Money


class PerformancePreviewTotals(BaseModel):
    delta_amount: Money
    withheld_amount: Money
    paid_amount: Money


class PerformancePreviewResponse(BaseModel):
    groups: list[PerformancePreviewGroup]
    people: list[PerformancePreviewPerson]
    totals: PerformancePreviewTotals
    selected_count: int
    order_count: int
    preview_token: str


class PerformanceBatchSummary(BaseModel):
    batch_no: str
    settled_at: CnDateTime
    operator_name: str | None
    months: list[str]
    line_count: int
    withheld_amount: Money
    paid_amount: Money


class PerformanceSettlementResponse(BaseModel):
    batch: PerformanceBatchSummary
    people: list[PerformancePreviewPerson]


class PerformanceHistoryRow(BaseModel):
    key: str
    order_id: int
    order_no: str
    sign_date: date
    month: str
    month_label: str
    person_id: int
    person_name: str
    role: PerformanceRole
    role_label: str
    point_display: str
    point_note: str
    point_changed: bool
    original_settled_amount: Money
    adjustment_amount: Money
    net_amount: Money
    status_label: str
    status_tone: str


class PerformanceRecap(BaseModel):
    entry_count: int
    original_total: Money
    adjustment_total: Money
    net_total: Money


class PerformanceSettlementRecord(BaseModel):
    batch_no: str
    operator_name: str | None
    settled_at: CnDateTime
    months: list[str]
    month_labels: list[str]
    line_count: int
    withheld_amount: Money
    paid_amount: Money


class PerformanceHistoryResponse(BaseModel):
    rows: list[PerformanceHistoryRow]
    recap: PerformanceRecap
    settlement_records: list[PerformanceSettlementRecord]
    employees: list[PerformanceEmployeeOption]
    months: list[PerformanceFilterOption]


class PerformanceDebtRow(BaseModel):
    order_id: int
    order_no: str
    sign_date: date
    month: str
    month_label: str
    role: PerformanceRole
    role_label: str
    point_display: str
    original_settled_amount: Money
    adjustment_amount: Money
    net_amount: Money
    created_at: CnDateTime
    batch_no: str | None


class PerformanceDebtDetailResponse(BaseModel):
    person_id: int
    person_name: str
    total_debt: Money
    count: int
    cause_text: str
    rows: list[PerformanceDebtRow]


class PerformanceCalculationEntry(BaseModel):
    person_id: int
    person_name: str
    role: PerformanceRole
    role_label: str
    point_display: str
    target_amount: Money
    original_settled_amount: Money
    adjustment_amount: Money
    adjust_label: str
    note: str | None


class PerformanceCalculationBatch(BaseModel):
    batch_no: str
    batch_date: date | None
    bank_label: str | None


class PerformanceCalculationResponse(BaseModel):
    order_id: int
    order_no: str
    sign_date: date
    month: str
    month_label: str
    sign_amount: Money
    status_label: str
    status_tone: str
    receipt_batch: PerformanceCalculationBatch | None
    point_note: str
    entries: list[PerformanceCalculationEntry]


class PerformanceReceiptBatchRow(BaseModel):
    order_id: int
    order_no: str
    sign_date: date
    month: str
    month_label: str
    sign_amount: Money
    points_text: str
    status_label: str
    status_tone: str


class PerformanceReceiptBatchCard(BaseModel):
    batch_key: str
    batch_no: str
    batch_date: date | None
    batch_date_label: str
    bank_label: str
    month_tag: str
    is_cross_month: bool
    order_count: int
    rows: list[PerformanceReceiptBatchRow]
    pending_amount: Money
    settled_amount: Money


class PerformanceReceiptBatchesResponse(BaseModel):
    batches: list[PerformanceReceiptBatchCard]


class PerformanceSalesTierInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    up_to_amount: Decimal | None = None
    rate: Decimal


class PerformanceRuleUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_updated_at: datetime | None
    sales_tiers: list[PerformanceSalesTierInput] = Field(default_factory=list)
    follower_threshold_amount: Decimal
    follower_fixed_amount: Decimal
    follower_over_rate: Decimal
    receptionist_amount: Decimal
    manager_rate: Decimal


class PerformanceRuleData(BaseModel):
    version_label: str
    effective_month: str
    effective_month_label: str
    updated_at: datetime
    sales_tiers: list[PerformanceSalesTierOut]
    follower_threshold_amount: Money
    follower_fixed_amount: Money
    follower_over_rate: Rate
    receptionist_amount: Money
    manager_rate: Rate
    summary_rows: list[PerformanceFilterOption]


class PerformanceRuleVersionRow(BaseModel):
    version_label: str
    effective_month: str
    effective_month_label: str
    status_label: str
    status_tone: str
    summary: str


class PerformanceManagerBox(BaseModel):
    current_id: int | None
    current_name: str
    locked: bool
    status_label: str
    status_tone: str
    hint: str
    updated_at: datetime | None
    options: list[PerformanceFilterOption]


class PerformanceRulesResponse(BaseModel):
    selected_month: str | None
    default_month: str | None
    month_options: list[PerformanceFilterOption]
    rule: PerformanceRuleData | None
    rule_summary: str
    versions: list[PerformanceRuleVersionRow]
    editable_months: list[str]
    manager: PerformanceManagerBox
    rule_locked: bool
    can_edit_rule: bool
    start_month: str | None
    is_empty: bool


class PerformanceManagerUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    manager_user_id: int | None = Field(ge=1, le=2_147_483_647)
    expected_updated_at: datetime | None
