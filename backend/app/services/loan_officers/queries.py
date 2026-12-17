"""信贷员查询：列表分页、详情、统计（spec 002 §6.11–§6.14）。"""

from datetime import UTC, date, datetime

from sqlalchemy import Select, false, func, or_, select
from sqlalchemy.orm import Session

from app.core.db_ids import DB_BIGINT_MAX, is_valid_db_id
from app.core.errors import AppError
from app.models.bank import Bank, BankBranch
from app.models.loan_officer import LoanOfficer
from app.schemas.loan_officer import (
    LoanOfficerFilter,
    LoanOfficerResponse,
    LoanOfficerStats,
    PaginatedLoanOfficers,
)
from app.services.banks.common import ERR_OFFICER_NOT_FOUND, SHANGHAI, today_shanghai
from app.services.loan_officers.common import officer_or_404


def _base_select() -> Select[tuple[LoanOfficer, BankBranch, Bank]]:
    return (
        select(LoanOfficer, BankBranch, Bank)
        .join(BankBranch, BankBranch.id == LoanOfficer.branch_id)
        .join(Bank, Bank.id == BankBranch.bank_id)
    )


def _has_invalid_id_filter(filters: LoanOfficerFilter) -> bool:
    """查询过滤 ID 越界（<1 或 >int4）时按无命中处理，不绑定到 int4 列。"""
    return any(
        value is not None and not is_valid_db_id(value)
        for value in (filters.bank_id, filters.branch_id)
    )


def _clauses(filters: LoanOfficerFilter, *, include_status: bool = True) -> list:
    clauses = []
    if filters.bank_id is not None:
        clauses.append(
            BankBranch.bank_id == filters.bank_id if is_valid_db_id(filters.bank_id) else false()
        )
    if filters.branch_id is not None:
        clauses.append(
            LoanOfficer.branch_id == filters.branch_id
            if is_valid_db_id(filters.branch_id)
            else false()
        )
    if include_status and filters.status != "all":
        clauses.append(LoanOfficer.status == filters.status)
    if filters.q:
        escaped = filters.q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        clauses.append(
            or_(
                LoanOfficer.name.ilike(pattern, escape="\\"),
                LoanOfficer.phone.ilike(pattern, escape="\\"),
                LoanOfficer.other_contact.ilike(pattern, escape="\\"),
                BankBranch.name.ilike(pattern, escape="\\"),
            )
        )
    return clauses


def _to_response(officer: LoanOfficer, branch: BankBranch, bank: Bank) -> LoanOfficerResponse:
    return LoanOfficerResponse(
        id=officer.id,
        bank_id=bank.id,
        bank_name=bank.name,
        bank_short_name=bank.short_name,
        branch_id=branch.id,
        branch_name=branch.name,
        name=officer.name,
        phone=officer.phone,
        other_contact=officer.other_contact,
        status=officer.status,
        leave_date=officer.leave_date,
        remark=officer.remark,
        created_at=officer.created_at,
        updated_at=officer.updated_at,
    )


def get_officer(db: Session, officer_id: int) -> LoanOfficerResponse:
    officer_or_404(db, officer_id)
    row = db.execute(_base_select().where(LoanOfficer.id == officer_id)).first()
    if row is None:
        raise AppError(ERR_OFFICER_NOT_FOUND, code=40413, status_code=404)
    officer, branch, bank = row
    return _to_response(officer, branch, bank)


def list_officers(db: Session, filters: LoanOfficerFilter) -> PaginatedLoanOfficers:
    if _has_invalid_id_filter(filters):
        return PaginatedLoanOfficers(
            items=[], total=0, page=filters.page, page_size=filters.page_size
        )
    clauses = _clauses(filters)
    total = (
        db.scalar(
            select(func.count(LoanOfficer.id))
            .join(BankBranch, BankBranch.id == LoanOfficer.branch_id)
            .join(Bank, Bank.id == BankBranch.bank_id)
            .where(*clauses)
        )
        or 0
    )
    offset = (filters.page - 1) * filters.page_size
    # 超大页码直接视为空页：避免 OFFSET 绑定超出 PostgreSQL BIGINT 触发 500。
    rows = (
        db.execute(
            _base_select()
            .where(*clauses)
            .order_by(LoanOfficer.updated_at.desc(), LoanOfficer.id.desc())
            .offset(offset)
            .limit(filters.page_size)
        ).all()
        if offset <= DB_BIGINT_MAX
        else []
    )
    return PaginatedLoanOfficers(
        items=[_to_response(officer, branch, bank) for officer, branch, bank in rows],
        total=total,
        page=filters.page,
        page_size=filters.page_size,
    )


def _local_date(value: datetime) -> date:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(SHANGHAI).date()


def _in_month(value: datetime, today: date) -> bool:
    local = _local_date(value)
    return local.year == today.year and local.month == today.month


def officer_stats(db: Session, filters: LoanOfficerFilter) -> LoanOfficerStats:
    if _has_invalid_id_filter(filters):
        # 过滤 ID 越界：列表无命中，所有统计（含 branch_total 辅助计数）归零。
        return LoanOfficerStats(
            active_total=0,
            left_total=0,
            total=0,
            covered_branch_count=0,
            branch_total=0,
            month_added=0,
            contact_rate=0,
        )
    clauses = _clauses(filters, include_status=False)
    rows = db.execute(
        select(
            LoanOfficer.status,
            LoanOfficer.branch_id,
            LoanOfficer.created_at,
            LoanOfficer.phone,
        )
        .join(BankBranch, BankBranch.id == LoanOfficer.branch_id)
        .join(Bank, Bank.id == BankBranch.bank_id)
        .where(*clauses)
    ).all()
    active = sum(1 for status, *_ in rows if status == "active")
    left = sum(1 for status, *_ in rows if status == "left")
    covered = {branch_id for status, branch_id, *_ in rows if status == "active"}
    today = today_shanghai()
    # 口径为“created_at 落在当前自然月”，不限制状态（002 §6.13）。
    month_added = sum(
        1 for _status, _branch_id, created_at, _phone in rows if _in_month(created_at, today)
    )
    with_phone = sum(1 for *_rest, phone in rows if phone)
    total = len(rows)
    contact_rate = int(round(with_phone * 100 / total)) if total else 0

    if filters.branch_id is not None:
        branch_total = (
            db.scalar(select(func.count(BankBranch.id)).where(BankBranch.id == filters.branch_id))
            or 0
        )
    elif filters.bank_id is not None:
        branch_total = (
            db.scalar(
                select(func.count(BankBranch.id)).where(BankBranch.bank_id == filters.bank_id)
            )
            or 0
        )
    else:
        branch_total = db.scalar(select(func.count(BankBranch.id))) or 0

    return LoanOfficerStats(
        active_total=active,
        left_total=left,
        total=total,
        covered_branch_count=len(covered),
        branch_total=branch_total,
        month_added=month_added,
        contact_rate=contact_rate,
    )
