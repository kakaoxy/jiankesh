"""签单工作台（058 §3.2）：有效签单订单的日 / 周 / 月汇总、个人分摊、银行与趋势。"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, load_only

from app.models import (
    Bank,
    BankBranch,
    MortgageOrder,
    User,
    WorkbenchReporterGroup,
    WorkbenchReporterGroupMember,
)
from app.schemas.workbench import (
    WorkbenchBankRow,
    WorkbenchPeople,
    WorkbenchPeopleGroup,
    WorkbenchPeriodStat,
    WorkbenchPeriodStats,
    WorkbenchPersonRow,
    WorkbenchSigningResponse,
    WorkbenchTrendItem,
)
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.orders.access import can_access_ops_scope
from app.services.orders.queries import sales_options_statement
from app.services.workbench.common import (
    MIN_QUERYABLE_MONTH,
    ZERO,
    MonthWindow,
    PeriodAccumulator,
    StatAccumulator,
    period_hits,
    periods_of,
    q2,
    resolve_month,
    six_month_spans,
)

_ORDER_FIELDS: tuple[str, ...] = (
    "id",
    "sign_date",
    "stage",
    "commercial_loan_amount",
    "sales_id",
    "sales_name",
    "secondary_sales_id",
    "secondary_sales_name",
    "secondary_sales_contribution_percent",
    "bank_branch_id",
    "bank_branch_name",
    "bank_full_name",
    "bank_short_name",
    "bank_id",
)
UNASSIGNED_PERSON_NAME = "未归属"
UNASSIGNED_PERSON_FALLBACK = "未分配"
UNGROUPED_NAME = "未分组"
UNASSIGNED_INSTITUTION = "未归属机构"


def _valid_order_conditions() -> list[Any]:
    return [
        MortgageOrder.sign_date.is_not(None),
        MortgageOrder.stage != "cancelled",
        MortgageOrder.commercial_loan_amount.is_not(None),
        MortgageOrder.commercial_loan_amount >= 0,
    ]


@dataclass(frozen=True, slots=True)
class OrderAllocation:
    primary_id: int | None
    primary_amount: Decimal
    secondary_id: int | None
    secondary_amount: Decimal | None


def allocate_order(order: MortgageOrder) -> OrderAllocation:
    """D3 销售人分摊：第二销售人取 round_half_up(商贷额 × 比例 / 100, 2)，报单人取尾差。"""
    amount = q2(order.commercial_loan_amount or ZERO)
    secondary_id = order.secondary_sales_id
    percent = order.secondary_sales_contribution_percent
    if (
        secondary_id is None
        or percent is None
        or secondary_id == order.sales_id
        or not (ZERO < percent < Decimal("100"))
    ):
        return OrderAllocation(order.sales_id, amount, None, None)
    second_amount = q2(amount * percent / Decimal("100"))
    return OrderAllocation(order.sales_id, amount - second_amount, secondary_id, second_amount)


def _self_share(order: MortgageOrder, user_id: int) -> tuple[int, Decimal] | None:
    allocation = allocate_order(order)
    if order.sales_id == user_id:
        return 1, allocation.primary_amount
    if allocation.secondary_id == user_id and allocation.secondary_amount is not None:
        return 0, allocation.secondary_amount
    return None


@dataclass
class _BankAccumulator:
    bank_branch_id: int | None
    bank_name: str | None
    institution_name: str
    stats: PeriodAccumulator = field(default_factory=PeriodAccumulator)
    has_window_order: bool = False


def _resolve_bank(
    order: MortgageOrder,
    branches: dict[int, BankBranch],
    banks: dict[int, Bank],
) -> tuple[tuple[str, object], int | None, str | None, str]:
    branch = branches.get(order.bank_branch_id) if order.bank_branch_id is not None else None
    bank = banks.get(order.bank_id) if order.bank_id is not None else None
    if bank is None and branch is not None:
        bank = banks.get(branch.bank_id)
    bank_name = (
        (bank.name if bank is not None else None)
        or order.bank_short_name
        or order.bank_full_name
        or None
    )
    institution_name = (
        (branch.name if branch is not None else None)
        or order.bank_branch_name
        or order.bank_full_name
        or UNASSIGNED_INSTITUTION
    )
    if order.bank_branch_id is not None:
        key: tuple[str, object] = ("b", order.bank_branch_id)
    else:
        key = ("n", order.bank_branch_name or order.bank_full_name or UNASSIGNED_INSTITUTION)
    return key, order.bank_branch_id, bank_name, institution_name


def _available_months(db: Session, today: date) -> list[str]:
    month_expr = func.to_char(MortgageOrder.sign_date, "YYYY-MM")
    rows = db.scalars(select(month_expr).where(*_valid_order_conditions()).distinct()).all()
    current_key = today.strftime("%Y-%m")
    months = {str(row) for row in rows if row}
    months.add(current_key)
    # 未来或无法生成近 6 月趋势的月份不可查询，不进入前端月份选项。
    return sorted(
        (month for month in months if MIN_QUERYABLE_MONTH <= month <= current_key), reverse=True
    )


def _sum_row_stats(rows: list[WorkbenchPersonRow]) -> WorkbenchPeriodStats:
    def _one(period: str) -> WorkbenchPeriodStat:
        count = 0
        amount = ZERO
        for row in rows:
            stat = getattr(row, period)
            count += stat.count
            amount += stat.amount
        return WorkbenchPeriodStat(count=count, amount=q2(amount))

    return WorkbenchPeriodStats(day=_one("day"), week=_one("week"), month=_one("month"))


def _row_sort_key(row: WorkbenchPersonRow) -> tuple[Any, ...]:
    return (
        -row.month.amount,
        -row.month.count,
        1 if row.user_id is None else 0,
        row.name,
        row.user_id or 0,
    )


def _bank_sort_key(row: WorkbenchBankRow) -> tuple[Any, ...]:
    return (
        -row.month.amount,
        -row.month.count,
        row.institution_name,
        1 if row.bank_branch_id is None else 0,
        row.bank_branch_id or 0,
    )


def get_signing(db: Session, current: CurrentUser, month: str | None) -> WorkbenchSigningResponse:
    today = today_shanghai()
    window: MonthWindow = resolve_month(month, today=today)
    has_finance = "finance.order.view" in current.permissions
    is_full = has_finance or can_access_ops_scope(current)
    scope = "full" if is_full else "self"

    spans = six_month_spans(window.year, window.month_num)
    range_start = min(spans[0].start, window.week_start, window.start)
    order_conditions: list[Any] = [
        *_valid_order_conditions(),
        MortgageOrder.sign_date >= range_start,
        MortgageOrder.sign_date <= window.as_of,
    ]
    if not is_full:
        # 本人视角只读取自己参与的有效签单，减少加载量并避免把他人订单带入进程内聚合。
        order_conditions.append(
            or_(
                MortgageOrder.sales_id == current.id,
                MortgageOrder.secondary_sales_id == current.id,
            )
        )
    orders = list(
        db.scalars(
            select(MortgageOrder)
            .options(load_only(*(getattr(MortgageOrder, name) for name in _ORDER_FIELDS)))
            .where(*order_conditions)
        )
    )
    available_months = _available_months(db, today)

    groups: list[WorkbenchReporterGroup] = []
    group_map: dict[int, WorkbenchReporterGroup] = {}
    membership: dict[int, int] = {}
    all_member_ids: set[int] = set()
    candidates: list[tuple[int, str]] = []
    if is_full:
        groups = list(
            db.scalars(
                select(WorkbenchReporterGroup).order_by(
                    WorkbenchReporterGroup.sort_order, WorkbenchReporterGroup.id
                )
            )
        )
        group_map = {group.id: group for group in groups}
        for member in db.scalars(select(WorkbenchReporterGroupMember)):
            all_member_ids.add(member.user_id)
            if member.group_id in group_map:
                membership[member.user_id] = member.group_id
        candidates = [
            (row[0], row[1])
            for row in db.execute(sales_options_statement().order_by(User.name, User.id)).all()
        ]

    needed_user_ids: set[int] = {current.id} | all_member_ids | {uid for uid, _ in candidates}
    snapshot_names: dict[int, str] = {}
    for order in orders:
        if order.sales_id is not None:
            needed_user_ids.add(order.sales_id)
            if order.sales_name:
                snapshot_names.setdefault(order.sales_id, order.sales_name)
        if order.secondary_sales_id is not None:
            needed_user_ids.add(order.secondary_sales_id)
            if order.secondary_sales_name:
                snapshot_names.setdefault(order.secondary_sales_id, order.secondary_sales_name)
    user_names: dict[int, str] = {}
    if needed_user_ids:
        for user_id, name in db.execute(
            select(User.id, User.name).where(User.id.in_(needed_user_ids))
        ).all():
            user_names[user_id] = name
    user_names.setdefault(current.id, current.name)

    def _name_of(user_id: int) -> str:
        # 订单快照姓名为先（与 finance.employee_payables 同源），无快照时才取 users.name。
        return snapshot_names.get(user_id) or user_names.get(user_id) or UNASSIGNED_PERSON_FALLBACK

    branch_ids = {order.bank_branch_id for order in orders if order.bank_branch_id is not None}
    branches = (
        {row.id: row for row in db.scalars(select(BankBranch).where(BankBranch.id.in_(branch_ids)))}
        if branch_ids
        else {}
    )
    bank_ids = {order.bank_id for order in orders if order.bank_id is not None}
    bank_ids.update(branch.bank_id for branch in branches.values())
    banks = (
        {row.id: row for row in db.scalars(select(Bank).where(Bank.id.in_(bank_ids)))}
        if bank_ids
        else {}
    )

    totals_acc = PeriodAccumulator()
    bank_accs: dict[tuple[str, object], _BankAccumulator] = {}
    person_accs: dict[int | None, PeriodAccumulator] = {}
    trend_accs: dict[str, StatAccumulator] = {span.key: StatAccumulator() for span in spans}

    def _add_person(
        user_id: int | None,
        hits: tuple[bool, bool, bool],
        *,
        count: int,
        amount: Decimal,
    ) -> None:
        acc = person_accs.get(user_id)
        if acc is None:
            acc = PeriodAccumulator()
            person_accs[user_id] = acc
        acc.add(hits, count=count, amount=amount)

    def _add_bank(
        order: MortgageOrder,
        hits: tuple[bool, bool, bool],
        *,
        count: int,
        amount: Decimal,
    ) -> None:
        key, branch_id, bank_name, institution_name = _resolve_bank(order, branches, banks)
        acc = bank_accs.get(key)
        if acc is None:
            acc = _BankAccumulator(
                bank_branch_id=branch_id,
                bank_name=bank_name,
                institution_name=institution_name,
            )
            bank_accs[key] = acc
        acc.stats.add(hits, count=count, amount=amount)
        # day / week / month 任一窗口有有效签单即返回该机构；月初所在周可能跨到上月。
        acc.has_window_order = acc.has_window_order or any(hits)

    for order in orders:
        assert order.sign_date is not None
        hits = period_hits(order.sign_date, window)
        amount = q2(order.commercial_loan_amount or ZERO)
        if any(hits):
            if is_full:
                totals_acc.add(hits, count=1, amount=amount)
                _add_bank(order, hits, count=1, amount=amount)
                allocation = allocate_order(order)
                _add_person(
                    allocation.primary_id,
                    hits,
                    count=1,
                    amount=allocation.primary_amount,
                )
                if allocation.secondary_id is not None and allocation.secondary_amount is not None:
                    _add_person(
                        allocation.secondary_id,
                        hits,
                        count=0,
                        amount=allocation.secondary_amount,
                    )
            else:
                share = _self_share(order, current.id)
                if share is not None:
                    count, share_amount = share
                    totals_acc.add(hits, count=count, amount=share_amount)
                    _add_bank(order, hits, count=count, amount=share_amount)
        if order.sign_date <= window.as_of:
            trend_key = order.sign_date.strftime("%Y-%m")
            trend_acc = trend_accs.get(trend_key)
            if trend_acc is not None:
                if is_full:
                    trend_acc.add(1, amount)
                else:
                    share = _self_share(order, current.id)
                    if share is not None:
                        trend_acc.add(share[0], share[1])

    banks_out = [
        WorkbenchBankRow(
            bank_branch_id=acc.bank_branch_id,
            bank_name=acc.bank_name,
            institution_name=acc.institution_name,
            day=acc.stats.day.to_schema(),
            week=acc.stats.week.to_schema(),
            month=acc.stats.month.to_schema(),
        )
        for acc in bank_accs.values()
        if acc.has_window_order
    ]
    banks_out.sort(key=_bank_sort_key)

    trend = [
        WorkbenchTrendItem(
            month=span.key,
            count=trend_accs[span.key].count,
            amount=q2(trend_accs[span.key].amount),
        )
        for span in spans
    ]

    if is_full:
        candidate_ids = {user_id for user_id, _ in candidates}
        row_ids: set[int | None] = set(candidate_ids) | set(all_member_ids)
        for user_id, acc in person_accs.items():
            if user_id is None:
                if (
                    acc.day.count
                    or acc.week.count
                    or acc.month.count
                    or acc.day.amount
                    or acc.week.amount
                    or acc.month.amount
                ):
                    row_ids.add(None)
            elif (
                user_id in candidate_ids
                or user_id in all_member_ids
                or acc.month.count > 0
                or acc.month.amount > 0
                or acc.week.count > 0
                or acc.week.amount > 0
                or acc.day.count > 0
                or acc.day.amount > 0
            ):
                row_ids.add(user_id)

        rows: list[WorkbenchPersonRow] = []
        for user_id in row_ids:
            acc = person_accs.get(user_id) or PeriodAccumulator()
            if user_id is None:
                name = UNASSIGNED_PERSON_NAME
                group_id = None
                group_name = UNGROUPED_NAME
            else:
                name = _name_of(user_id)
                group_id = membership.get(user_id)
                if group_id is not None and group_id in group_map:
                    group_name = group_map[group_id].name
                else:
                    group_id = None
                    group_name = UNGROUPED_NAME
            stats = acc.to_schema()
            rows.append(
                WorkbenchPersonRow(
                    user_id=user_id,
                    name=name,
                    group_id=group_id,
                    group_name=group_name,
                    day=stats.day,
                    week=stats.week,
                    month=stats.month,
                )
            )
        rows.sort(key=_row_sort_key)
        by_group: dict[int | None, list[WorkbenchPersonRow]] = {}
        for row in rows:
            by_group.setdefault(row.group_id, []).append(row)
        people_groups: list[WorkbenchPeopleGroup] = []
        for group in groups:
            group_rows = by_group.get(group.id)
            if not group_rows:
                continue
            people_groups.append(
                WorkbenchPeopleGroup(
                    id=group.id,
                    name=group.name,
                    is_ungrouped=False,
                    totals=_sum_row_stats(group_rows),
                    rows=group_rows,
                )
            )
        ungrouped_rows = by_group.get(None)
        if ungrouped_rows:
            people_groups.append(
                WorkbenchPeopleGroup(
                    id=None,
                    name=UNGROUPED_NAME,
                    is_ungrouped=True,
                    totals=_sum_row_stats(ungrouped_rows),
                    rows=ungrouped_rows,
                )
            )
        people = WorkbenchPeople(show_groups=True, groups=people_groups, all=rows)
    else:
        stats = totals_acc.to_schema()
        self_row = WorkbenchPersonRow(
            user_id=current.id,
            name=current.name,
            group_id=None,
            group_name=None,
            day=stats.day,
            week=stats.week,
            month=stats.month,
        )
        people = WorkbenchPeople(show_groups=False, groups=[], all=[self_row])

    return WorkbenchSigningResponse(
        month=window.month,
        is_current_month=window.is_current_month,
        scope=scope,
        as_of=window.as_of,
        periods=periods_of(window),
        available_months=available_months,
        can_manage_groups=is_full and has_finance,
        totals=totals_acc.to_schema(),
        trend=trend,
        people=people,
        banks=banks_out,
    )
