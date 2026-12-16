"""财务订单模块接口契约（049 §5）：请求/响应模型。

金额/费率/时间序列化别名与枚举字面量在 `finance_types.py`，请求体在 `finance_requests.py`；
此处统一再导出，保证 `from app.schemas.finance import ...` 的契约名不变。
"""

from datetime import date

from pydantic import BaseModel

from app.schemas.finance_requests import (
    FinanceAdvanceSubsidyRequest as FinanceAdvanceSubsidyRequest,
)
from app.schemas.finance_requests import (
    FinanceBranchReminderUpdate as FinanceBranchReminderUpdate,
)
from app.schemas.finance_requests import (
    FinanceReminderSettingsUpdate as FinanceReminderSettingsUpdate,
)
from app.schemas.finance_settlements import (
    FinanceBankReceipt as FinanceBankReceipt,
)
from app.schemas.finance_settlements import (
    FinanceBankSettlementGroup as FinanceBankSettlementGroup,
)
from app.schemas.finance_settlements import (
    FinanceBankSettlementOrder as FinanceBankSettlementOrder,
)
from app.schemas.finance_settlements import (
    FinanceBankSettlementsResponse as FinanceBankSettlementsResponse,
)
from app.schemas.finance_settlements import (
    FinanceBankSettlementStats as FinanceBankSettlementStats,
)
from app.schemas.finance_settlements import (
    FinanceEmployeePayment as FinanceEmployeePayment,
)
from app.schemas.finance_settlements import (
    FinanceEmployeeSettlementGroup as FinanceEmployeeSettlementGroup,
)
from app.schemas.finance_settlements import (
    FinanceEmployeeSettlementOrder as FinanceEmployeeSettlementOrder,
)
from app.schemas.finance_settlements import (
    FinanceEmployeeSettlementsResponse as FinanceEmployeeSettlementsResponse,
)
from app.schemas.finance_settlements import (
    FinanceEmployeeSettlementStats as FinanceEmployeeSettlementStats,
)
from app.schemas.finance_types import (
    CnDateTime as CnDateTime,
)
from app.schemas.finance_types import (
    FinanceAdvanceFilter as FinanceAdvanceFilter,
)
from app.schemas.finance_types import (
    FinanceAdvanceMode as FinanceAdvanceMode,
)
from app.schemas.finance_types import (
    FinanceCostFilter as FinanceCostFilter,
)
from app.schemas.finance_types import (
    FinanceDueState as FinanceDueState,
)
from app.schemas.finance_types import (
    FinanceExportScope as FinanceExportScope,
)
from app.schemas.finance_types import (
    FinanceGroupDueState as FinanceGroupDueState,
)
from app.schemas.finance_types import (
    FinanceOrderStatus as FinanceOrderStatus,
)
from app.schemas.finance_types import (
    FinanceOrderTab as FinanceOrderTab,
)
from app.schemas.finance_types import (
    FinancePayableItemTag as FinancePayableItemTag,
)
from app.schemas.finance_types import (
    FinanceRecordKind as FinanceRecordKind,
)
from app.schemas.finance_types import (
    FinanceReminderKind as FinanceReminderKind,
)
from app.schemas.finance_types import (
    FinanceReminderState as FinanceReminderState,
)
from app.schemas.finance_types import (
    FinanceRiskFilter as FinanceRiskFilter,
)
from app.schemas.finance_types import (
    FinanceTimelineState as FinanceTimelineState,
)
from app.schemas.finance_types import (
    Money as Money,
)
from app.schemas.finance_types import (
    OptCnDateTime as OptCnDateTime,
)
from app.schemas.finance_types import (
    OptMoney as OptMoney,
)
from app.schemas.finance_types import (
    Rate as Rate,
)

# ---------- 总览 ----------


class FinanceBankOption(BaseModel):
    bank_id: int
    bank_name: str


class FinanceOrderTabItem(BaseModel):
    key: FinanceOrderTab
    label: str
    count: int


class FinanceOrderStats(BaseModel):
    bank_total: Money
    bank_paid: Money
    bank_out: Money
    bank_paid_pct: int
    pay_total: Money
    pay_paid: Money
    pay_out: Money
    pay_paid_pct: int
    reminder_count: int
    overdue_count: int
    soon_count: int
    oldest_overdue_days: int
    pending_count: int
    pending_receivable_total: Money


class FinanceOrderListItem(BaseModel):
    id: int
    finance_no: str
    order_no: str
    client_name: str | None
    bank_id: int | None
    bank_name: str | None
    bank_branch_id: int | None
    institution_name: str
    sales_id: int | None
    sales_name: str | None
    sign_date: date | None
    disbursement_date: date | None
    disbursed: bool
    status: FinanceOrderStatus
    status_label: str
    advance_subsidy: bool
    has_cost: bool
    cost_amount: Money
    cost_note: str | None
    receivable_total: Money
    receivable_paid: Money
    receivable_out: Money
    payable_total: Money
    payable_paid: Money
    payable_out: Money
    advance_subsidy_amount: Money
    advance_subsidy_if_marked: Money
    advance_subsidy_base: Money
    advance_subsidy_base_label: str
    receivable_due_date: date | None
    payable_due_date: date | None
    receivable_state: FinanceDueState
    payable_state: FinanceDueState
    receivable_note: str
    payable_note: str
    receivable_paid_pct: int
    payable_paid_pct: int
    selectable: bool
    select_disabled_reason: str | None


class FinanceOrderListResponse(BaseModel):
    items: list[FinanceOrderListItem]
    total: int
    page: int
    page_size: int
    total_orders: int
    tabs: list[FinanceOrderTabItem]
    stats: FinanceOrderStats
    bank_options: list[FinanceBankOption]
    advance_rate: Rate
    today: date


class FinanceSelectableIdsResponse(BaseModel):
    ids: list[int]
    count: int


# ---------- 详情 ----------


class FinanceReceivableItem(BaseModel):
    key: str
    name: str
    tag: str
    formula: str
    total: Money
    paid: Money
    outstanding: Money
    settled: bool
    settled_at: OptCnDateTime


class FinanceBankCard(BaseModel):
    branch_name: str
    bank_name: str | None
    policy_version_no: int | None
    policy_effective_from: date | None
    snapshot_missing: bool
    base_label: str
    commercial_amount: Money
    fund_amount: Money
    total_amount: Money
    items: list[FinanceReceivableItem]
    receipt_count: int
    last_receipt_date: date | None
    last_receipt_channel: str | None
    last_receipt_amount: OptMoney
    receivable_total: Money
    receivable_paid: Money
    receivable_out: Money
    paid_pct: int
    due_date: date | None
    due_state: FinanceDueState
    due_label: str


class FinancePayableItem(BaseModel):
    key: str
    name: str
    formula: str
    amount: Money
    included: bool
    tag: FinancePayableItemTag | None


class FinancePayableCard(BaseModel):
    sale_name: str
    policy_text: str
    subsidy_rate: Rate
    sign_base_label: str
    sign_commercial_amount: Money
    current_base_label: str
    current_commercial_amount: Money
    sign_estimate_total: OptMoney
    policy_total: Money
    recalc_delta: OptMoney
    subsidy_amount: Money
    subsidy_estimate: bool
    items: list[FinancePayableItem]
    payable_total: Money
    payable_paid: Money
    payable_out: Money
    paid_pct: int
    due_date: date | None
    due_state: FinanceDueState
    due_label: str
    recalc_note: str | None


class FinanceOrderExcerpt(BaseModel):
    contract_amount: OptMoney
    loan_method: str | None
    loan_amount: OptMoney
    commercial_loan_amount: OptMoney
    fund_loan_amount: OptMoney
    property_address: str | None
    officer_name: str | None
    follow_up_name: str | None
    receiver_name: str | None
    supervision: str | None
    supervision_agency_name: str | None
    sales_name: str | None
    secondary_sales_name: str | None
    secondary_sales_contribution_percent: OptMoney
    primary_contribution_percent: Money
    contribution_locked: bool


class FinanceSettlementRecord(BaseModel):
    key: str
    kind: FinanceRecordKind
    date: date
    amount: Money
    type_label: str
    party: str
    channel: str
    allocation_text: str
    reference_text: str
    operator_name: str | None
    created_at: CnDateTime


class FinanceTimelineItem(BaseModel):
    state: FinanceTimelineState
    date: date | None
    title: str
    note: str


class FinanceOrderDetailResponse(FinanceOrderListItem):
    bank: FinanceBankCard
    payable: FinancePayableCard
    excerpt: FinanceOrderExcerpt
    records: list[FinanceSettlementRecord]
    timeline: list[FinanceTimelineItem]
    today: date


# ---------- 批量垫付补贴 ----------


class FinanceAdvanceChangedItem(BaseModel):
    finance_order_id: int
    finance_no: str
    advance_subsidy: bool
    subsidy_amount: Money
    payable_total: Money
    payable_out: Money
    payable_due_date: date | None
    is_estimate: bool
    payable_state: FinanceDueState
    payable_note: str


class FinanceAdvanceSkippedItem(BaseModel):
    finance_order_id: int
    finance_no: str
    reason: str


class FinanceAdvanceSubsidyResponse(BaseModel):
    mode: FinanceAdvanceMode
    changed_count: int
    skipped_count: int
    delta_total: Money
    changed: list[FinanceAdvanceChangedItem]
    skipped: list[FinanceAdvanceSkippedItem]


# ---------- 到期提醒 ----------


class FinanceBranchReminderSetting(BaseModel):
    branch_id: int
    institution_name: str
    days: int
    is_custom: bool


class FinanceReminderSettings(BaseModel):
    employee_non_advance_days: int
    employee_advance_days: int
    advance_subsidy_rate: Rate
    updated_by_name: str | None
    updated_at: OptCnDateTime
    branches: list[FinanceBranchReminderSetting]


class FinanceReminderStats(BaseModel):
    total_count: int
    payable_count: int
    receivable_count: int
    overdue_count: int
    soon_count: int
    overdue_amount: Money
    soon_amount: Money
    overdue_earliest_due: date | None
    soon_nearest_due: date | None
    overdue_earliest_days: int | None
    soon_nearest_days: int | None


class FinanceReminderItem(BaseModel):
    key: str
    kind: FinanceReminderKind
    kind_label: str
    finance_order_id: int
    finance_no: str
    order_no: str
    client_name: str | None
    party_name: str
    institution_name: str
    due_date: date
    due_short: str
    days: int
    state: FinanceReminderState
    note: str
    outstanding: Money
    action_label: str
    action_href: str


class FinanceRemindersResponse(BaseModel):
    today: date
    settings: FinanceReminderSettings
    stats: FinanceReminderStats
    items: list[FinanceReminderItem]


class FinanceReminderSummary(BaseModel):
    reminder_count: int
    overdue_count: int
    soon_count: int
