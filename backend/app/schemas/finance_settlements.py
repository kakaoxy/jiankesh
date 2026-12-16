"""财务订单模块结算汇总契约（049 §5.9–5.10）：银行结算与员工结算响应模型。"""

from datetime import date

from pydantic import BaseModel

from app.schemas.finance_types import (
    FinanceDueState,
    FinanceGroupDueState,
    Money,
)

# ---------- 银行结算 ----------


class FinanceBankReceipt(BaseModel):
    id: int
    receipt_no: str
    date: date
    amount: Money
    finance_order_id: int
    finance_no: str
    client_name: str | None
    channel: str
    operator_name: str | None


class FinanceBankSettlementOrder(BaseModel):
    finance_order_id: int
    finance_no: str
    order_no: str
    client_name: str | None
    sign_date: date | None
    disbursement_date: date | None
    receivable_total: Money
    receivable_paid: Money
    receivable_out: Money
    state: FinanceDueState
    note: str
    due_date: date | None


class FinanceBankSettlementStats(BaseModel):
    receivable_total: Money
    receivable_paid: Money
    receivable_out: Money
    institution_count: int
    disbursed_order_count: int
    paid_pct: int
    receipt_count: int
    pending_count: int
    institutions_with_out: int
    overdue_institution_count: int
    pending_receivable_total: Money


class FinanceBankSettlementGroup(BaseModel):
    branch_id: int | None
    institution_name: str
    bank_id: int | None
    bank_name: str | None
    disbursed_order_count: int
    pending_order_count: int
    receivable_total: Money
    receivable_paid: Money
    receivable_out: Money
    receipt_count: int
    receipts: list[FinanceBankReceipt]
    orders: list[FinanceBankSettlementOrder]
    pending_receivable_total: Money
    overdue_count: int
    soon_count: int
    due_state: FinanceGroupDueState
    due_main: str
    due_sub: str


class FinanceBankSettlementsResponse(BaseModel):
    stats: FinanceBankSettlementStats
    groups: list[FinanceBankSettlementGroup]


# ---------- 员工结算 ----------


class FinanceEmployeePayment(BaseModel):
    id: int
    payment_no: str
    date: date
    amount: Money
    finance_order_id: int
    finance_no: str
    channel: str
    operator_name: str | None


class FinanceEmployeeSettlementOrder(BaseModel):
    finance_order_id: int
    finance_no: str
    order_no: str
    client_name: str | None
    institution_name: str
    sign_date: date | None
    disbursement_date: date | None
    payable_total: Money
    payable_paid: Money
    payable_out: Money
    advance_subsidy: bool
    advance_subsidy_amount: Money
    state: FinanceDueState
    note: str
    due_date: date | None


class FinanceEmployeeSettlementStats(BaseModel):
    payable_total: Money
    payable_paid: Money
    payable_out: Money
    overdue_amount: Money
    employee_count: int
    disbursed_order_count: int
    paid_pct: int
    payment_count: int
    employees_with_out: int
    unpaid_order_count: int
    overdue_employee_count: int
    overdue_order_count: int
    overdue_earliest_due: date | None


class FinanceEmployeeSettlementGroup(BaseModel):
    employee_key: str
    employee_id: int | None
    employee_name: str
    initial: str
    disbursed_order_count: int
    pending_order_count: int
    payable_total: Money
    payable_paid: Money
    payable_out: Money
    payment_count: int
    payments: list[FinanceEmployeePayment]
    orders: list[FinanceEmployeeSettlementOrder]
    pending_payable_total: Money
    overdue_count: int
    soon_count: int
    due_state: FinanceGroupDueState
    due_main: str
    due_sub: str


class FinanceEmployeeSettlementsResponse(BaseModel):
    stats: FinanceEmployeeSettlementStats
    groups: list[FinanceEmployeeSettlementGroup]
