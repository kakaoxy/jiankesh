"""信贷员域公共规则：存在性、机构状态、日期约束。"""

from datetime import date

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.bank import BankBranch
from app.models.loan_officer import LoanOfficer
from app.services.banks.common import (
    ERR_BRANCH_DISABLED,
    ERR_LEAVE_FUTURE,
    ERR_OFFICER_NOT_FOUND,
    branch_or_404,
    today_shanghai,
)


def officer_or_404(db: Session, officer_id: int) -> LoanOfficer:
    officer = db.get(LoanOfficer, officer_id)
    if officer is None:
        raise AppError(ERR_OFFICER_NOT_FOUND, code=40413, status_code=404)
    return officer


def ensure_branch_accepts_officer(db: Session, branch_id: int) -> BankBranch:
    branch = branch_or_404(db, branch_id)
    if branch.status != "active":
        raise AppError(ERR_BRANCH_DISABLED, code=42216, status_code=422)
    return branch


def validate_leave_date(status: str, leave_date: date | None) -> None:
    if status == "left":
        if leave_date is None:
            raise AppError("离职时必须填写离职日期", code=42201, status_code=422)
        if leave_date > today_shanghai():
            raise AppError(ERR_LEAVE_FUTURE, code=42217, status_code=422)
    elif leave_date is not None:
        raise AppError("在职信贷员离职日期必须为空", code=42201, status_code=422)
