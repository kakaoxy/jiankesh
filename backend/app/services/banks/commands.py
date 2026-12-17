"""合作银行与机构写操作：校验、事务、审计（spec 002 §8）。"""

from typing import Any

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.db_ids import DB_ID_MAX, db_id_field_message, ensure_db_id_field
from app.core.errors import AppError
from app.models.bank import Bank, BankBranch
from app.schemas.bank import (
    BankCreate,
    BankResponse,
    BankUpdate,
    BranchCreate,
    BranchDetailResponse,
    BranchUpdate,
)
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.banks.common import (
    ERR_BRANCH_DUPLICATE,
    actor,
    bank_or_404,
    branch_or_404,
    normalize_phone,
)
from app.services.banks.queries import build_bank_response, get_branch


def _bank_snapshot(bank: Bank) -> dict[str, Any]:
    return {
        "name": bank.name,
        "short_name": bank.short_name,
        "status": bank.status,
        "remark": bank.remark,
    }


def _branch_snapshot(branch: BankBranch) -> dict[str, Any]:
    return {
        "bank_id": branch.bank_id,
        "name": branch.name,
        "full_name": branch.full_name,
        "level": branch.level,
        "city": branch.city,
        "district": branch.district,
        "address": branch.address,
        "phone": branch.phone,
        "contact_department": branch.contact_department,
        "contact_name": branch.contact_name,
        "status": branch.status,
        "sort_order": branch.sort_order,
        "remark": branch.remark,
    }


def _short_name_taken(db: Session, short_name: str) -> bool:
    return db.scalar(select(Bank.id).where(Bank.short_name == short_name).limit(1)) is not None


def _ensure_sort_order_range(sort_order: int | None) -> None:
    """sort_order 落 int4 列：上界由服务层守卫，下界由 schema `ge=0` 拦截。"""
    if sort_order is not None and sort_order > DB_ID_MAX:
        message = db_id_field_message(sort_order)
        raise AppError(message, code=42201, status_code=422, field_errors={"sort_order": message})


def _branch_name_taken(db: Session, bank_id: int, name: str, exclude_id: int | None = None) -> bool:
    query = select(BankBranch.id).where(BankBranch.bank_id == bank_id, BankBranch.name == name)
    if exclude_id is not None:
        query = query.where(BankBranch.id != exclude_id)
    return db.scalar(query.limit(1)) is not None


def create_bank(
    db: Session, current: CurrentUser, payload: BankCreate, request: Request | None = None
) -> BankResponse:
    if _short_name_taken(db, payload.short_name):
        raise AppError(
            "银行简称已存在",
            code=40920,
            status_code=409,
            field_errors={"short_name": "银行简称已存在"},
        )
    bank = Bank(
        name=payload.name,
        short_name=payload.short_name,
        status=payload.status,
        remark=payload.remark,
        created_by=current.id,
        updated_by=current.id,
    )
    db.add(bank)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(
            "银行简称已存在",
            code=40920,
            status_code=409,
            field_errors={"short_name": "银行简称已存在"},
        ) from None
    record_audit(
        db,
        request,
        action_code="bank.branch.create",
        result="success",
        actor=actor(db, current),
        object_type="bank",
        object_id=str(bank.id),
        object_name=bank.name,
        detail_summary=f"新增合作银行 {bank.name}",
        after=_bank_snapshot(bank),
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            "银行简称已存在",
            code=40920,
            status_code=409,
            field_errors={"short_name": "银行简称已存在"},
        ) from None
    db.refresh(bank)
    return build_bank_response(db, bank)


def update_bank(
    db: Session,
    current: CurrentUser,
    bank_id: int,
    payload: BankUpdate,
    request: Request | None = None,
) -> BankResponse:
    bank = bank_or_404(db, bank_id)
    updates = payload.model_dump(exclude_unset=True)
    for required in ("name", "short_name", "status"):
        if required in updates and updates[required] is None:
            updates.pop(required)
    short_name = updates.get("short_name")
    if (
        short_name is not None
        and short_name != bank.short_name
        and _short_name_taken(db, short_name)
    ):
        raise AppError(
            "银行简称已存在",
            code=40920,
            status_code=409,
            field_errors={"short_name": "银行简称已存在"},
        )
    before = _bank_snapshot(bank)
    for field, value in updates.items():
        setattr(bank, field, value)
    if _bank_snapshot(bank) == before:
        return build_bank_response(db, bank)
    bank.updated_by = current.id
    record_audit(
        db,
        request,
        action_code="bank.branch.update",
        result="success",
        actor=actor(db, current),
        object_type="bank",
        object_id=str(bank.id),
        object_name=bank.name,
        detail_summary=f"编辑合作银行 {bank.name}",
        before=before,
        after=_bank_snapshot(bank),
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            "银行简称已存在",
            code=40920,
            status_code=409,
            field_errors={"short_name": "银行简称已存在"},
        ) from None
    db.refresh(bank)
    return build_bank_response(db, bank)


def create_branch(
    db: Session, current: CurrentUser, payload: BranchCreate, request: Request | None = None
) -> BranchDetailResponse:
    ensure_db_id_field(payload.bank_id, "bank_id")
    _ensure_sort_order_range(payload.sort_order)
    bank = bank_or_404(db, payload.bank_id)
    if _branch_name_taken(db, bank.id, payload.name):
        raise AppError(
            ERR_BRANCH_DUPLICATE,
            code=40921,
            status_code=409,
            field_errors={"name": ERR_BRANCH_DUPLICATE},
        )
    phone = normalize_phone(payload.phone)
    max_sort = (
        db.scalar(select(func.max(BankBranch.sort_order)).where(BankBranch.bank_id == bank.id)) or 0
    )
    sort_order = payload.sort_order if payload.sort_order is not None else max_sort + 1
    _ensure_sort_order_range(sort_order)
    branch = BankBranch(
        bank_id=bank.id,
        name=payload.name,
        full_name=payload.full_name,
        level=payload.level,
        city=payload.city,
        district=payload.district,
        address=payload.address,
        phone=phone,
        contact_department=payload.contact_department,
        contact_name=payload.contact_name,
        status=payload.status,
        sort_order=sort_order,
        remark=payload.remark,
        created_by=current.id,
        created_by_name=current.name,
        updated_by=current.id,
        updated_by_name=current.name,
    )
    db.add(branch)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(
            ERR_BRANCH_DUPLICATE,
            code=40921,
            status_code=409,
            field_errors={"name": ERR_BRANCH_DUPLICATE},
        ) from None
    record_audit(
        db,
        request,
        action_code="bank.branch.create",
        result="success",
        actor=actor(db, current),
        object_type="bank_branch",
        object_id=str(branch.id),
        object_name=f"{bank.short_name}·{branch.name}",
        detail_summary=f"新增银行机构 {bank.short_name}·{branch.name}",
        after=_branch_snapshot(branch),
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            ERR_BRANCH_DUPLICATE,
            code=40921,
            status_code=409,
            field_errors={"name": ERR_BRANCH_DUPLICATE},
        ) from None
    db.refresh(branch)
    return get_branch(db, branch.id)


def update_branch(
    db: Session,
    current: CurrentUser,
    branch_id: int,
    payload: BranchUpdate,
    request: Request | None = None,
) -> BranchDetailResponse:
    branch = branch_or_404(db, branch_id)
    updates = payload.model_dump(exclude_unset=True)
    for required in ("name", "full_name", "level", "city", "district", "status", "sort_order"):
        if required in updates and updates[required] is None:
            updates.pop(required)
    if "sort_order" in updates:
        _ensure_sort_order_range(updates["sort_order"])
    name = updates.get("name")
    if (
        name is not None
        and name != branch.name
        and _branch_name_taken(db, branch.bank_id, name, branch.id)
    ):
        raise AppError(
            ERR_BRANCH_DUPLICATE,
            code=40921,
            status_code=409,
            field_errors={"name": ERR_BRANCH_DUPLICATE},
        )
    before = _branch_snapshot(branch)
    if "phone" in updates:
        phone = updates.pop("phone")
        if not phone:
            raise AppError(
                "请输入有效的联系电话",
                code=42215,
                status_code=422,
                field_errors={"phone": "请输入有效的联系电话"},
            )
        normalized = normalize_phone(phone)
        if normalized != branch.phone:
            updates["phone"] = normalized
    for field, value in updates.items():
        setattr(branch, field, value)
    if _branch_snapshot(branch) == before:
        return get_branch(db, branch.id)
    branch.updated_by = current.id
    branch.updated_by_name = current.name
    record_audit(
        db,
        request,
        action_code="bank.branch.update",
        result="success",
        actor=actor(db, current),
        object_type="bank_branch",
        object_id=str(branch.id),
        object_name=f"{branch.name}",
        detail_summary=f"编辑银行机构 {branch.name}",
        before=before,
        after=_branch_snapshot(branch),
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            ERR_BRANCH_DUPLICATE,
            code=40921,
            status_code=409,
            field_errors={"name": ERR_BRANCH_DUPLICATE},
        ) from None
    db.refresh(branch)
    return get_branch(db, branch.id)
