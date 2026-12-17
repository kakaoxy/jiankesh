"""信贷员域公共规则：存在性、机构状态、日期约束。"""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db_ids import ensure_db_id_field, is_valid_db_id
from app.core.errors import AppError
from app.models.bank import BankBranch
from app.models.loan_officer import LoanOfficer
from app.services.banks.common import (
    ERR_BRANCH_DISABLED,
    ERR_LEAVE_FUTURE,
    ERR_OFFICER_NOT_FOUND,
    today_shanghai,
)


def officer_or_404(db: Session, officer_id: int) -> LoanOfficer:
    officer = db.get(LoanOfficer, officer_id) if is_valid_db_id(officer_id) else None
    if officer is None:
        raise AppError(ERR_OFFICER_NOT_FOUND, code=40413, status_code=404)
    return officer


def ensure_branch_accepts_officer(db: Session, branch_id: int) -> BankBranch:
    # 请求体引用 ID 越界：422 + fieldErrors.branch_id，不绑定 int4 参数。
    ensure_db_id_field(branch_id, "branch_id")
    # 锁住机构行：并发停用必须等本事务结束，避免 check-then-act 竞态。
    branch = db.scalar(select(BankBranch).where(BankBranch.id == branch_id).with_for_update())
    if branch is None:
        raise AppError(
            "银行机构不存在",
            code=42216,
            status_code=422,
            field_errors={"branch_id": "银行机构不存在"},
        )
    if branch.status != "active":
        raise AppError(
            ERR_BRANCH_DISABLED,
            code=42216,
            status_code=422,
            field_errors={"branch_id": ERR_BRANCH_DISABLED},
        )
    return branch


def validate_leave_date(status: str, leave_date: date | None) -> None:
    if status == "left":
        if leave_date is None:
            raise AppError(
                "离职时必须填写离职日期",
                code=42201,
                status_code=422,
                field_errors={"leave_date": "离职时必须填写离职日期"},
            )
        if leave_date > today_shanghai():
            raise AppError(
                ERR_LEAVE_FUTURE,
                code=42217,
                status_code=422,
                field_errors={"leave_date": ERR_LEAVE_FUTURE},
            )
    elif leave_date is not None:
        raise AppError(
            "在职信贷员离职日期必须为空",
            code=42201,
            status_code=422,
            field_errors={"leave_date": "在职信贷员离职日期必须为空"},
        )
