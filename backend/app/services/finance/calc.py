"""财务订单计算唯一真源（049 §4）：整单编排、到期状态、提醒统计。

输入：MortgageOrder、FinanceOrder、应收结算项、回款、付款、policy_snapshot、提醒配置。
列表、详情、结算汇总、到期提醒、导出全部复用本模块的计算结果，禁止另写一套公式（C3）。
分项公式在 `calc_items.py`，本模块统一再导出；金额一律 Decimal，舍入集中 `q2` / `pct`。
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from zoneinfo import ZoneInfo

from app.models.bank import Bank, BankBranch
from app.models.finance import (
    FinanceBranchReminderSetting,
    FinancePayment,
    FinanceReceipt,
    FinanceReceivableSettlement,
    FinanceSetting,
)
from app.models.order import FinanceOrder, MortgageOrder
from app.services.finance.calc_items import (
    RECEIVABLE_ORDER as RECEIVABLE_ORDER,
)
from app.services.finance.calc_items import (
    THOUSAND,
    ZERO,
    PayableItemCalc,
    ReceivableItemCalc,
    _payable_items,
    _receivable_items,
    _sign_estimate,
    _snapshot_effective_from,
    _snapshot_version,
    normalize_institution,
    q2,
)
from app.services.finance.calc_items import (
    fmt_money as fmt_money,
)
from app.services.finance.calc_items import (
    fmt_plain as fmt_plain,
)
from app.services.finance.calc_items import (
    fmt_rate as fmt_rate,
)

SHANGHAI = ZoneInfo("Asia/Shanghai")
DEFAULT_NON_ADVANCE_DAYS = 60
DEFAULT_ADVANCE_DAYS = 90
DEFAULT_BRANCH_DAYS = 90
DEFAULT_SUBSIDY_RATE = Decimal("0.300")
RECEIPT_CHANNEL = "订单详情 · 单笔登记"
UNREGISTERED_INSTITUTION = "未登记机构"
UNREGISTERED_EMPLOYEE = "未登记销售"
SELECT_DISABLED_REASON = "员工应付已结清，垫付补贴标记变更规则待确认"

STATUS_LABELS: dict[str, str] = {
    "wait_disburse": "待放款",
    "todo": "待结算",
    "partial": "部分结算",
    "done": "已结清",
}
TAB_ORDER: tuple[tuple[str, str], ...] = (
    ("all", "全部"),
    ("wait_disburse", "待放款"),
    ("todo", "待结算"),
    ("partial", "部分结算"),
    ("done", "已结清"),
)


def pct(part: Decimal, total: Decimal) -> int:
    if total == 0:
        return 0
    return int((part * Decimal("100") / total).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def receipt_channel(receipt: FinanceReceipt) -> str:
    """到账渠道：批量导入回款显示导入批次，单笔登记保持既有文案。"""
    if receipt.import_batch_id is not None:
        batch_no = getattr(receipt, "import_batch_no", None)
        return f"回款导入 · {batch_no}" if batch_no else "回款导入"
    return RECEIPT_CHANNEL


def shanghai_date(value: datetime | None) -> date | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=ZoneInfo("UTC"))
    return value.astimezone(SHANGHAI).date()


@dataclass
class CalcConfig:
    employee_non_advance_days: int = DEFAULT_NON_ADVANCE_DAYS
    employee_advance_days: int = DEFAULT_ADVANCE_DAYS
    advance_subsidy_rate: Decimal = DEFAULT_SUBSIDY_RATE
    branch_days: Mapping[int, int] = field(default_factory=dict)


@dataclass
class CalcContext:
    today: date
    config: CalcConfig
    banks: Mapping[int, Bank]
    branches: Mapping[int, BankBranch]
    settlements: Mapping[int, list[FinanceReceivableSettlement]]
    receipts: Mapping[int, list[FinanceReceipt]]
    payments: Mapping[int, list[FinancePayment]]


@dataclass
class AlertEntry:
    kind: str  # payable / receivable
    days: int
    due_date: date
    outstanding: Decimal
    note: str
    state: str  # over / soon


@dataclass
class AlertStats:
    reminder_count: int = 0
    overdue_count: int = 0
    soon_count: int = 0
    oldest_overdue_days: int = 0


@dataclass
class ComputedOrder:
    finance: FinanceOrder
    order: MortgageOrder
    disbursed: bool
    today: date
    # 机构/员工归属
    branch_id: int | None
    bank_id: int | None
    bank_name: str | None
    institution_name: str
    branch_days: int
    employee_key: str
    employee_id: int | None
    employee_name: str
    # 基数与日期
    base_sign: Decimal
    base_disbursed: Decimal
    base: Decimal
    base_label: str
    d0: date | None
    fund_amount: Decimal
    total_amount: Decimal
    # 应收
    snapshot: dict[str, Any]
    snapshot_missing: bool
    policy_version_no: int | None
    policy_effective_from: date | None
    receivables: list[ReceivableItemCalc]
    receivable_total: Decimal
    receivable_paid: Decimal
    receivable_out: Decimal
    receivable_paid_pct: int
    receivable_due_date: date | None
    receivable_state: str
    receivable_note: str
    receivable_rel_days: int | None
    # 应付
    policy_total: Decimal
    sign_estimate_total: Decimal | None
    recalc_delta: Decimal | None
    subsidy_rate: Decimal
    advance_subsidy_if_marked: Decimal
    advance_subsidy_amount: Decimal
    payable_total: Decimal
    payable_paid: Decimal
    payable_out: Decimal
    payable_paid_pct: int
    payable_items: list[PayableItemCalc]
    payable_days: int
    payable_due_date: date | None
    payable_state: str
    payable_note: str
    payable_rel_days: int | None
    # 状态与记录
    status: str
    status_label: str
    selectable: bool
    select_disabled_reason: str | None
    receipts: list[FinanceReceipt]
    payments: list[FinancePayment]
    settlements: list[FinanceReceivableSettlement]


# ---------- 纯函数口径 ----------


def base_sign(order: MortgageOrder) -> Decimal:
    if order.loan_method == "公积金":
        return ZERO
    if order.commercial_loan_amount is not None:
        return q2(order.commercial_loan_amount)
    return q2(order.loan_amount) if order.loan_amount is not None else ZERO


def base_disbursed(order: MortgageOrder) -> Decimal:
    if order.loan_method == "公积金":
        return ZERO
    if order.disbursement_commercial_amount is not None:
        return q2(order.disbursement_commercial_amount)
    return q2(order.disbursement_amount) if order.disbursement_amount is not None else ZERO


def _resolve_institution(
    order: MortgageOrder,
    banks: Mapping[int, Bank],
    branches: Mapping[int, BankBranch],
) -> tuple[int | None, int | None, str | None, str]:
    branch = branches.get(order.bank_branch_id) if order.bank_branch_id is not None else None
    if branch is None:
        candidates: list[BankBranch] = []
        for item in branches.values():
            if (
                order.bank_full_name
                and item.full_name == order.bank_full_name
                or (
                    order.bank_branch_name
                    and item.name == order.bank_branch_name
                    and (order.bank_id is None or item.bank_id == order.bank_id)
                )
            ):
                candidates.append(item)
        if len(candidates) == 1:
            branch = candidates[0]
    raw = order.bank_full_name or (branch.full_name if branch is not None else None)
    # 049 §10.5：既无现存 branch 行、又无名称快照的订单统一归入「未登记机构」，
    # 不下发任何真实 bank_id/bank_name，避免未登记组被真实银行筛选/选项命中。
    if branch is None and not raw:
        return None, None, None, UNREGISTERED_INSTITUTION
    bank = banks.get(order.bank_id) if order.bank_id is not None else None
    if bank is None and branch is not None:
        bank = banks.get(branch.bank_id)
    # 049 §4.5：归属/筛选只下发仍存在的机构/银行 id；悬空历史 id 不作为真实机构返回。
    branch_id = branch.id if branch is not None else None
    bank_id = bank.id if bank is not None else None
    if not raw and bank is not None and branch is not None:
        raw = f"{bank.name}{branch.name}"
    institution_name = normalize_institution(raw)
    return branch_id, bank_id, bank.name if bank is not None else None, institution_name


def _due_state(
    outstanding: Decimal, due: date | None, disbursed: bool, today: date
) -> tuple[str, str, int | None]:
    if not disbursed:
        return "pending", "待放款后起算", None
    if outstanding <= 0:
        return "settled", "", None
    if due is None:
        return "later", "", None
    days = (due - today).days
    if days < 0:
        return "over", f"逾期 {-days} 天", days
    if days == 0:
        return "soon", "今天到期", 0
    if days <= 7:
        return "soon", f"剩 {days} 天", days
    return "later", f"剩 {days} 天", days


def compute_order(
    finance: FinanceOrder,
    order: MortgageOrder,
    ctx: CalcContext,
    *,
    build_payable_items: bool = True,
) -> ComputedOrder:
    """按 049 §4 计算单个财务订单的全部派生值。

    `build_payable_items=False` 仅跳过应付分项展示明细（`payable_items`）的组装；
    应付合计/已付/未付、到期状态等全部派生值仍由本函数同一公式计算，不变。
    """
    today = ctx.today
    cfg = ctx.config
    disbursed = finance.status == "disbursed"
    branch_id, bank_id, bank_name, institution_name = _resolve_institution(
        order, ctx.banks, ctx.branches
    )
    # 049 §10.2 #8：仅 bank_branches 仍存在的机构可单独覆盖回款天数；悬空 branch_id 的
    # 历史订单按默认 90 天（与提醒设置列表只列仍存在机构保持一致，孤立设置行不生效）。
    branch_exists = branch_id is not None and branch_id in ctx.branches
    branch_days = (
        cfg.branch_days.get(branch_id) if branch_exists and branch_id is not None else None
    ) or DEFAULT_BRANCH_DAYS
    sales_name = order.sales_name or None
    employee_id = order.sales_id
    employee_key = f"u:{employee_id}" if employee_id is not None else f"n:{sales_name or '未登记'}"
    employee_name = sales_name or UNREGISTERED_EMPLOYEE

    sign_base = base_sign(order)
    disb_base = base_disbursed(order)
    base = disb_base if disbursed else sign_base
    base_label = "放款商贷" if disbursed else "签单商贷"
    d0 = order.disbursement_date if disbursed else None
    if disbursed and d0 is None:
        d0 = shanghai_date(finance.disbursed_at)
    if disbursed:
        fund_amount = q2(order.disbursement_fund_amount or ZERO)
        total_amount = q2(order.disbursement_amount or ZERO)
    else:
        fund_amount = q2(order.fund_loan_amount or ZERO)
        total_amount = q2(order.loan_amount or ZERO)

    settlements = ctx.settlements.get(finance.id, [])
    receipts = ctx.receipts.get(finance.id, [])
    payments = ctx.payments.get(finance.id, [])
    receivables, snapshot_missing, snapshot = _receivable_items(order, base, settlements)
    receivable_total = q2(sum((item.total for item in receivables), ZERO))
    receivable_paid = q2(sum((item.paid for item in receivables), ZERO))
    receivable_out = max(ZERO, receivable_total - receivable_paid)
    recv_due = d0 + timedelta(days=branch_days) if disbursed and d0 is not None else None
    recv_state, recv_note, recv_rel_days = _due_state(receivable_out, recv_due, disbursed, today)

    policy_total = q2(order.sales_policy_amount) if order.sales_policy_amount is not None else ZERO
    sign_estimate_total = _sign_estimate(order, sign_base)
    recalc_delta = (
        q2(policy_total - sign_estimate_total)
        if disbursed and sign_estimate_total is not None
        else None
    )
    subsidy_rate = cfg.advance_subsidy_rate
    advance_if_marked = q2(base * subsidy_rate / THOUSAND)
    advance_amount = advance_if_marked if finance.advance_subsidy else ZERO
    payable_total = q2(policy_total + advance_amount)
    payable_paid = q2(sum((row.amount for row in payments), ZERO))
    payable_out = max(ZERO, payable_total - payable_paid)
    payable_items = (
        _payable_items(
            order,
            finance,
            disbursed=disbursed,
            base=base,
            subsidy_rate=subsidy_rate,
            advance_amount=advance_amount,
            payable_total=payable_total,
        )
        if build_payable_items
        else []
    )
    payable_days = (
        cfg.employee_advance_days if finance.advance_subsidy else cfg.employee_non_advance_days
    )
    pay_due = d0 + timedelta(days=payable_days) if disbursed and d0 is not None else None
    pay_state, pay_note, pay_rel_days = _due_state(payable_out, pay_due, disbursed, today)

    if not disbursed:
        status = "wait_disburse"
    elif receivable_out <= 0 and payable_out <= 0:
        status = "done"
    elif receivable_paid > 0 or payable_paid > 0:
        status = "partial"
    else:
        status = "todo"
    selectable = (not disbursed) or payable_out > 0

    sorted_receipts = sorted(receipts, key=lambda row: (row.received_date, row.id), reverse=True)
    sorted_payments = sorted(payments, key=lambda row: (row.paid_date, row.id), reverse=True)
    return ComputedOrder(
        finance=finance,
        order=order,
        disbursed=disbursed,
        today=today,
        branch_id=branch_id,
        bank_id=bank_id,
        bank_name=bank_name,
        institution_name=institution_name,
        branch_days=branch_days,
        employee_key=employee_key,
        employee_id=employee_id,
        employee_name=employee_name,
        base_sign=sign_base,
        base_disbursed=disb_base,
        base=base,
        base_label=base_label,
        d0=d0,
        fund_amount=fund_amount,
        total_amount=total_amount,
        snapshot=snapshot,
        snapshot_missing=snapshot_missing,
        policy_version_no=_snapshot_version(snapshot),
        policy_effective_from=_snapshot_effective_from(snapshot),
        receivables=receivables,
        receivable_total=receivable_total,
        receivable_paid=receivable_paid,
        receivable_out=receivable_out,
        receivable_paid_pct=pct(receivable_paid, receivable_total),
        receivable_due_date=recv_due,
        receivable_state=recv_state,
        receivable_note=recv_note,
        receivable_rel_days=recv_rel_days,
        policy_total=policy_total,
        sign_estimate_total=sign_estimate_total,
        recalc_delta=recalc_delta,
        subsidy_rate=subsidy_rate,
        advance_subsidy_if_marked=advance_if_marked,
        advance_subsidy_amount=advance_amount,
        payable_total=payable_total,
        payable_paid=payable_paid,
        payable_out=payable_out,
        payable_paid_pct=pct(payable_paid, payable_total),
        payable_items=payable_items,
        payable_days=payable_days,
        payable_due_date=pay_due,
        payable_state=pay_state,
        payable_note=pay_note,
        payable_rel_days=pay_rel_days,
        status=status,
        status_label=STATUS_LABELS[status],
        selectable=selectable,
        select_disabled_reason=None if selectable else SELECT_DISABLED_REASON,
        receipts=sorted_receipts,
        payments=sorted_payments,
        settlements=settlements,
    )


def build_config(
    setting: FinanceSetting | None,
    branch_settings: Iterable[FinanceBranchReminderSetting],
) -> CalcConfig:
    branch_days = {row.branch_id: row.days for row in branch_settings}
    if setting is None:
        return CalcConfig(branch_days=branch_days)
    return CalcConfig(
        employee_non_advance_days=setting.employee_non_advance_days,
        employee_advance_days=setting.employee_advance_days,
        advance_subsidy_rate=setting.advance_subsidy_rate,
        branch_days=branch_days,
    )


def alert_entries(calc: ComputedOrder) -> list[AlertEntry]:
    """进入提醒队列的条目：已放款、未结、有到期日、剩余天数 <= 7（含逾期）。"""
    if not calc.disbursed:
        return []
    entries: list[AlertEntry] = []
    if (
        calc.receivable_out > 0
        and calc.receivable_due_date is not None
        and calc.receivable_rel_days is not None
        and calc.receivable_rel_days <= 7
    ):
        entries.append(
            AlertEntry(
                kind="receivable",
                days=calc.receivable_rel_days,
                due_date=calc.receivable_due_date,
                outstanding=calc.receivable_out,
                note=calc.receivable_note,
                state="over" if calc.receivable_rel_days < 0 else "soon",
            )
        )
    if (
        calc.payable_out > 0
        and calc.payable_due_date is not None
        and calc.payable_rel_days is not None
        and calc.payable_rel_days <= 7
    ):
        entries.append(
            AlertEntry(
                kind="payable",
                days=calc.payable_rel_days,
                due_date=calc.payable_due_date,
                outstanding=calc.payable_out,
                note=calc.payable_note,
                state="over" if calc.payable_rel_days < 0 else "soon",
            )
        )
    return entries


def alert_stats(entries: Iterable[AlertEntry]) -> AlertStats:
    stats = AlertStats()
    for entry in entries:
        stats.reminder_count += 1
        if entry.state == "over":
            stats.overdue_count += 1
            stats.oldest_overdue_days = max(stats.oldest_overdue_days, -entry.days)
        else:
            stats.soon_count += 1
    return stats


def alert_stats_for(calcs: Iterable[ComputedOrder]) -> AlertStats:
    entries: list[AlertEntry] = []
    for calc in calcs:
        entries.extend(alert_entries(calc))
    return alert_stats(entries)
