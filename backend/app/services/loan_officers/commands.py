"""信贷员写操作：校验、事务、审计（spec 002 §5.6/§5.7/§8）。"""

from typing import Any

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import mask_phone
from app.models.loan_officer import LoanOfficer
from app.schemas.loan_officer import LoanOfficerCreate, LoanOfficerResponse, LoanOfficerUpdate
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.banks.common import (
    ERR_PHONE_DUPLICATE,
    actor,
    normalize_phone,
)
from app.services.loan_officers.common import (
    ensure_branch_accepts_officer,
    officer_or_404,
    validate_leave_date,
)
from app.services.loan_officers.queries import get_officer


def _officer_snapshot(officer: LoanOfficer) -> dict[str, Any]:
    return {
        "branch_id": officer.branch_id,
        "name": officer.name,
        "phone": mask_phone(officer.phone),
        "other_contact": officer.other_contact,
        "status": officer.status,
        "leave_date": officer.leave_date.isoformat() if officer.leave_date else None,
        "remark": officer.remark,
    }


def _phone_taken(db: Session, branch_id: int, phone: str, exclude_id: int | None = None) -> bool:
    query = select(LoanOfficer.id).where(
        LoanOfficer.branch_id == branch_id, LoanOfficer.phone == phone
    )
    if exclude_id is not None:
        query = query.where(LoanOfficer.id != exclude_id)
    return db.scalar(query.limit(1)) is not None


def _detail_summary(officer: LoanOfficer, previous_status: str | None) -> str:
    if previous_status is None:
        return f"新增信贷员 {officer.name}"
    if previous_status == "active" and officer.status == "left":
        return f"{officer.name} 离职（{officer.leave_date}）"
    if previous_status == "left" and officer.status == "active":
        return f"{officer.name} 恢复在职"
    return f"编辑信贷员 {officer.name}"


def create_officer(
    db: Session,
    current: CurrentUser,
    payload: LoanOfficerCreate,
    request: Request | None = None,
) -> LoanOfficerResponse:
    ensure_branch_accepts_officer(db, payload.branch_id)
    phone = normalize_phone(payload.phone)
    if _phone_taken(db, payload.branch_id, phone):
        raise AppError(
            ERR_PHONE_DUPLICATE,
            code=40923,
            status_code=409,
            field_errors={"phone": ERR_PHONE_DUPLICATE},
        )
    status = payload.status
    if status == "active" and payload.leave_date is not None:
        raise AppError(
            "在职信贷员不能填写离职日期",
            code=42217,
            status_code=422,
            field_errors={"leave_date": "在职信贷员不能填写离职日期"},
        )
    leave_date = payload.leave_date if status == "left" else None
    validate_leave_date(status, leave_date)

    officer = LoanOfficer(
        branch_id=payload.branch_id,
        name=payload.name,
        phone=phone,
        other_contact=payload.other_contact,
        status=status,
        leave_date=leave_date,
        remark=payload.remark,
        created_by=current.id,
        updated_by=current.id,
    )
    db.add(officer)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(
            ERR_PHONE_DUPLICATE,
            code=40923,
            status_code=409,
            field_errors={"phone": ERR_PHONE_DUPLICATE},
        ) from None
    record_audit(
        db,
        request,
        action_code="bank.loan_officer.create",
        result="success",
        actor=actor(db, current),
        object_type="loan_officer",
        object_id=str(officer.id),
        object_name=officer.name,
        detail_summary=_detail_summary(officer, None),
        after=_officer_snapshot(officer),
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            ERR_PHONE_DUPLICATE,
            code=40923,
            status_code=409,
            field_errors={"phone": ERR_PHONE_DUPLICATE},
        ) from None
    db.refresh(officer)
    return get_officer(db, officer.id)


def update_officer(
    db: Session,
    current: CurrentUser,
    officer_id: int,
    payload: LoanOfficerUpdate,
    request: Request | None = None,
) -> LoanOfficerResponse:
    officer = officer_or_404(db, officer_id)
    updates = payload.model_dump(exclude_unset=True)
    if "name" in updates and updates["name"] is None:
        updates.pop("name")

    branch_id = updates.pop("branch_id", None)
    branch_changed = branch_id is not None and branch_id != officer.branch_id
    if branch_changed:
        ensure_branch_accepts_officer(db, branch_id)
    target_branch_id = branch_id if branch_changed else officer.branch_id

    phone_provided = "phone" in updates
    phone = updates.pop("phone", None)
    if phone_provided and not phone:
        raise AppError(
            "请输入有效的联系电话",
            code=42215,
            status_code=422,
            field_errors={"phone": "请输入有效的联系电话"},
        )
    normalized_phone = normalize_phone(phone) if phone else None
    candidate_phone = normalized_phone if normalized_phone is not None else officer.phone
    if (phone_provided or branch_changed) and _phone_taken(
        db,
        target_branch_id,
        candidate_phone,
        officer.id,
    ):
        raise AppError(
            ERR_PHONE_DUPLICATE,
            code=40923,
            status_code=409,
            field_errors={"phone": ERR_PHONE_DUPLICATE},
        )

    requested_status = updates.pop("status", None)
    leave_date_provided = "leave_date" in updates
    leave_date = updates.pop("leave_date", officer.leave_date)
    status = requested_status or officer.status
    if requested_status is None and leave_date_provided and leave_date is not None:
        status = "left"
    if requested_status == "active" and leave_date_provided and leave_date is not None:
        raise AppError(
            "在职信贷员不能填写离职日期",
            code=42217,
            status_code=422,
            field_errors={"leave_date": "在职信贷员不能填写离职日期"},
        )
    if status == "active":
        leave_date = None
    validate_leave_date(status, leave_date)

    previous_status = officer.status
    before = _officer_snapshot(officer)
    if branch_id is not None:
        officer.branch_id = branch_id
    if normalized_phone is not None:
        officer.phone = normalized_phone
    for field in ("name", "other_contact", "remark"):
        if field in updates:
            setattr(officer, field, updates[field])
    officer.status = status
    officer.leave_date = leave_date
    if _officer_snapshot(officer) == before:
        return get_officer(db, officer.id)
    officer.updated_by = current.id
    record_audit(
        db,
        request,
        action_code="bank.loan_officer.update",
        result="success",
        actor=actor(db, current),
        object_type="loan_officer",
        object_id=str(officer.id),
        object_name=officer.name,
        detail_summary=_detail_summary(officer, previous_status),
        before=before,
        after=_officer_snapshot(officer),
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            ERR_PHONE_DUPLICATE,
            code=40923,
            status_code=409,
            field_errors={"phone": ERR_PHONE_DUPLICATE},
        ) from None
    db.refresh(officer)
    return get_officer(db, officer.id)
