"""回款导入接口契约（053/054）。

金额/时间沿用 finance_types 的 Money/OptMoney/CnDateTime 序列化规则；
原始五列为文本留痕，解析后的金额/日期可为空（格式非法时前端回退原文展示）。
"""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.finance_types import CnDateTime, Money, OptCnDateTime, OptMoney

FinanceImportCaliber = Literal["company_pub", "company_pri", "company_sub", "stage", "special"]
FinanceImportBatchStatus = Literal[
    "pending_parse",
    "parsing",
    "parse_failed",
    "pending_review",
    "partial_posted",
    "posted",
    "closed",
    "cancelled",
]
FinanceImportParseStatus = Literal["pending", "parsing", "parsed", "failed"]
FinanceImportRowStatus = Literal["ready", "exception", "posted", "voided"]


class FinanceImportMatchedOrder(BaseModel):
    finance_order_id: int
    finance_no: str
    order_no: str
    client_name: str | None
    institution_name: str
    loan_amount: Money
    item_name: str | None
    item_total: OptMoney
    item_outstanding: OptMoney
    difference_amount: OptMoney


class FinanceImportRowResponse(BaseModel):
    id: int
    row_no: int
    raw_client_name: str | None
    raw_loan_amount: str | None
    raw_settlement_amount: str | None
    raw_branch_name: str | None
    raw_received_date: str | None
    client_name: str | None
    loan_amount: OptMoney
    settlement_amount: OptMoney
    branch_name: str | None
    received_date: date | None
    status: FinanceImportRowStatus
    status_label: str
    exception_code: str | None
    exception_label: str | None
    exception_message: str | None
    can_manual_match: bool
    is_manual: bool
    matched_order: FinanceImportMatchedOrder | None
    candidate_order_nos: list[str]
    candidate_count: int
    receipt_no: str | None
    posted_at: OptCnDateTime


class FinanceImportBatchSummary(BaseModel):
    id: int
    batch_no: str
    caliber: FinanceImportCaliber
    caliber_label: str
    file_name: str
    file_size: int
    uploaded_by_name: str | None
    uploaded_at: CnDateTime
    parse_status: FinanceImportParseStatus
    status: FinanceImportBatchStatus
    status_label: str
    total_count: int
    posted_count: int
    ready_count: int
    exception_count: int
    closed_at: OptCnDateTime
    read_only: bool


class FinanceImportBatchDetail(FinanceImportBatchSummary):
    parse_error: str | None
    parse_attempt: int
    parse_started_at: OptCnDateTime
    parse_finished_at: OptCnDateTime
    closed_by_name: str | None
    voucher_name: str | None
    voucher_uploaded_at: OptCnDateTime
    voucher_uploaded_by_name: str | None
    rows: list[FinanceImportRowResponse]
    matched_row_count: int
    matched_order_count: int
    unmatched_row_count: int
    confirm_count: int
    confirm_total: Money
    confirm_item_count: int
    confirm_order_count: int
    excluded_count: int
    posted_total: Money
    today: date


class FinanceImportListResponse(BaseModel):
    items: list[FinanceImportBatchSummary]
    latest_id: int | None
    max_file_bytes: int
    max_rows: int


class FinanceImportCandidate(BaseModel):
    finance_order_id: int
    finance_no: str
    order_no: str
    client_name: str | None
    institution_name: str
    loan_amount: Money
    item_name: str
    item_total: Money
    item_outstanding: Money


class FinanceImportCandidateListResponse(BaseModel):
    items: list[FinanceImportCandidate]
    total: int


class FinanceImportMatchRequest(BaseModel):
    finance_order_id: int = Field(ge=1, le=2_147_483_647)
    reason: str

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("请填写人工匹配原因")
        if len(value) > 200:
            raise ValueError("人工匹配原因不能超过 200 字")
        if "\x00" in value:
            raise ValueError("人工匹配原因不能包含空字符")
        try:
            value.encode("utf-8")
        except UnicodeEncodeError:
            raise ValueError("人工匹配原因包含不支持的字符") from None
        return value


class FinanceImportConfirmExpectedRow(BaseModel):
    """确认预览中的一行及其绑定的财务订单。"""

    row_id: int
    finance_order_id: int


class FinanceImportConfirmRequest(BaseModel):
    """确认入账动作请求：携带用户预览过的可确认行及其订单，防止并发变化后多入账或错配订单。"""

    expected_rows: list[FinanceImportConfirmExpectedRow] = Field(max_length=2000)

    @field_validator("expected_rows")
    @classmethod
    def validate_expected_rows(
        cls, value: list[FinanceImportConfirmExpectedRow]
    ) -> list[FinanceImportConfirmExpectedRow]:
        seen_row_ids: set[int] = set()
        for item in value:
            if item.row_id < 1 or item.row_id > 2_147_483_647:
                raise ValueError("可确认行标识不合法")
            if item.finance_order_id < 1 or item.finance_order_id > 2_147_483_647:
                raise ValueError("可确认财务订单标识不合法")
            if item.row_id in seen_row_ids:
                raise ValueError("可确认行标识重复")
            seen_row_ids.add(item.row_id)
        return value
