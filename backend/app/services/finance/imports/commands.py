"""回款导入写操作（054）：上传/重试/人工匹配/凭证/关闭。确认入账见 confirm.py。"""

import hashlib
from datetime import UTC, datetime
from pathlib import Path

from fastapi import Request, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.finance import FinanceReceipt
from app.models.finance_import import FinanceImportBatch, FinanceImportRow
from app.schemas.finance_imports import (
    FinanceImportBatchDetail,
    FinanceImportCaliber,
    FinanceImportMatchRequest,
)
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.finance import storage
from app.services.finance.common import record_finance_audit
from app.services.finance.imports.common import (
    CALIBER_LABELS,
    CODE_BATCH_CLOSED,
    CODE_BATCH_NOT_FOUND,
    CODE_CANDIDATE_INVALID,
    CODE_FILE_INVALID,
    CODE_NOT_PARSED,
    CODE_READ_ONLY,
    CODE_RETRY_NOT_ALLOWED,
    CODE_ROW_NOT_FOUND,
    CODE_ROW_POSTED,
    MAX_IMPORT_FILE_BYTES,
    MSG_BATCH_CLOSED,
    MSG_BATCH_NOT_FOUND,
    MSG_CANDIDATE_INVALID,
    MSG_FILE_EMPTY,
    MSG_FILE_INVALID,
    MSG_NOT_PARSED,
    MSG_READ_ONLY,
    MSG_RETRY_NOT_ALLOWED,
    MSG_ROW_NOT_FOUND,
    MSG_ROW_POSTED,
)
from app.services.finance.imports.matching import load_active_calcs
from app.services.finance.imports.queries import get_import_batch_detail
from app.services.finance.write_helpers import _next_id

AUDIT_ACTION = "finance.payment.import"


def _now() -> datetime:
    return datetime.now(UTC)


def _ensure_batch_id(batch_id: int) -> None:
    if batch_id < 1 or batch_id > 2_147_483_647:
        raise AppError(MSG_BATCH_NOT_FOUND, code=CODE_BATCH_NOT_FOUND, status_code=404)


def _latest_id(db: Session) -> int | None:
    return db.scalar(select(func.max(FinanceImportBatch.id)))


def _lock_batch(db: Session, batch_id: int) -> FinanceImportBatch:
    _ensure_batch_id(batch_id)
    batch = db.scalar(
        select(FinanceImportBatch).where(FinanceImportBatch.id == batch_id).with_for_update()
    )
    if batch is None:
        raise AppError(MSG_BATCH_NOT_FOUND, code=CODE_BATCH_NOT_FOUND, status_code=404)
    return batch


def _ensure_latest_writable(db: Session, batch: FinanceImportBatch) -> None:
    if _latest_id(db) != batch.id:
        raise AppError(MSG_READ_ONLY, code=CODE_READ_ONLY, status_code=409)


def _read_upload(upload: UploadFile | None) -> tuple[str, bytes]:
    if upload is None or not (upload.filename or "").strip():
        raise AppError(
            "请选择要上传的 .xlsx 文件",
            code=CODE_FILE_INVALID,
            status_code=422,
            field_errors={"file": "请选择要上传的 .xlsx 文件"},
        )
    name = storage.sanitize_filename(upload.filename)
    extension = Path(name).suffix.lower()
    if extension != ".xlsx":
        raise AppError(
            MSG_FILE_INVALID,
            code=CODE_FILE_INVALID,
            status_code=422,
            field_errors={"file": "仅支持 .xlsx 文件"},
        )
    data = upload.file.read(MAX_IMPORT_FILE_BYTES + 1)
    if not data:
        raise AppError(
            MSG_FILE_EMPTY,
            code=CODE_FILE_INVALID,
            status_code=422,
            field_errors={"file": MSG_FILE_EMPTY},
        )
    if len(data) > MAX_IMPORT_FILE_BYTES:
        raise AppError(
            MSG_FILE_INVALID,
            code=CODE_FILE_INVALID,
            status_code=422,
            field_errors={"file": MSG_FILE_INVALID},
        )
    return name, data


def create_import_batch(
    db: Session,
    current: CurrentUser,
    request: Request,
    *,
    file: UploadFile | None,
    caliber: FinanceImportCaliber,
) -> FinanceImportBatchDetail:
    if caliber not in CALIBER_LABELS:
        raise AppError(
            "本批口径不合法",
            code=CODE_FILE_INVALID,
            status_code=422,
            field_errors={"caliber": "本批口径不合法"},
        )
    file_name, content = _read_upload(file)
    stored: storage.StoredImportFile | None = None
    try:
        stored = storage.store_import_original(content, "xlsx")
        now = _now()
        business_day = today_shanghai()
        batch_id = _next_id(db, "finance_import_batches")
        batch = FinanceImportBatch(
            id=batch_id,
            batch_no=f"HR-{business_day:%Y%m%d}-{batch_id:03d}",
            caliber=caliber,
            file_name=file_name,
            file_size=len(content),
            file_sha256=hashlib.sha256(content).hexdigest(),
            original_storage=stored.storage,
            original_key=stored.key,
            uploaded_by_id=current.id,
            uploaded_by_name=current.name,
            created_at=now,
            parse_status="pending",
            parse_attempt=1,
        )
        db.add(batch)
        db.flush()
        record_finance_audit(
            db,
            request,
            current,
            action_code=AUDIT_ACTION,
            object_type="finance_import_batch",
            object_id=str(batch.id),
            object_name=batch.batch_no,
            detail_summary=f"上传回款导入文件：{batch.batch_no} · {CALIBER_LABELS[caliber]}口径",
            after={"batch_no": batch.batch_no, "caliber": caliber, "file_size": len(content)},
        )
        detail = get_import_batch_detail(db, batch.id)
        db.commit()
        return detail
    except Exception:
        db.rollback()
        if stored is not None:
            storage.remove_voucher(stored.storage, stored.key)
        raise


def retry_import_batch(
    db: Session, current: CurrentUser, request: Request, batch_id: int
) -> FinanceImportBatchDetail:
    batch = _lock_batch(db, batch_id)
    if batch.closed_at is not None:
        raise AppError(MSG_BATCH_CLOSED, code=CODE_BATCH_CLOSED, status_code=409)
    _ensure_latest_writable(db, batch)
    if batch.parse_status != "failed":
        raise AppError(MSG_RETRY_NOT_ALLOWED, code=CODE_RETRY_NOT_ALLOWED, status_code=409)
    batch.parse_attempt += 1
    batch.parse_status = "pending"
    batch.parse_error = None
    batch.parse_started_at = None
    batch.parse_finished_at = None
    record_finance_audit(
        db,
        request,
        current,
        action_code=AUDIT_ACTION,
        object_type="finance_import_batch",
        object_id=str(batch.id),
        object_name=batch.batch_no,
        detail_summary=f"重新解析回款导入批次：{batch.batch_no}",
        after={"batch_no": batch.batch_no, "parse_attempt": batch.parse_attempt},
    )
    db.flush()
    detail = get_import_batch_detail(db, batch.id)
    db.commit()
    return detail


def manual_match_import_row(
    db: Session,
    current: CurrentUser,
    request: Request,
    batch_id: int,
    row_id: int,
    payload: FinanceImportMatchRequest,
) -> FinanceImportBatchDetail:
    batch = _lock_batch(db, batch_id)
    if batch.closed_at is not None:
        raise AppError(MSG_BATCH_CLOSED, code=CODE_BATCH_CLOSED, status_code=409)
    _ensure_latest_writable(db, batch)
    if batch.parse_status != "parsed":
        raise AppError(MSG_NOT_PARSED, code=CODE_NOT_PARSED, status_code=409)
    if row_id < 1 or row_id > 2_147_483_647:
        raise AppError(MSG_ROW_NOT_FOUND, code=CODE_ROW_NOT_FOUND, status_code=404)
    row = db.scalar(
        select(FinanceImportRow)
        .where(FinanceImportRow.id == row_id, FinanceImportRow.batch_id == batch_id)
        .with_for_update()
    )
    if row is None:
        raise AppError(MSG_ROW_NOT_FOUND, code=CODE_ROW_NOT_FOUND, status_code=404)
    posted = db.scalar(select(FinanceReceipt.id).where(FinanceReceipt.import_row_id == row.id))
    if posted is not None:
        raise AppError(MSG_ROW_POSTED, code=CODE_ROW_POSTED, status_code=409)
    if row.data_issue_code:
        message = "该行数据格式异常，请修正模板后重新上传"
        raise AppError(
            message,
            code=CODE_CANDIDATE_INVALID,
            status_code=422,
            field_errors={"finance_order_id": message},
        )
    calcs = load_active_calcs(db, [payload.finance_order_id])
    calc = calcs.get(payload.finance_order_id)
    item = (
        next((entry for entry in calc.receivables if entry.key == batch.caliber), None)
        if calc is not None
        else None
    )
    if calc is None or not calc.disbursed or item is None or item.outstanding <= 0:
        raise AppError(
            MSG_CANDIDATE_INVALID,
            code=CODE_CANDIDATE_INVALID,
            status_code=422,
            field_errors={"finance_order_id": MSG_CANDIDATE_INVALID},
        )
    now = _now()
    row.finance_order_id = payload.finance_order_id
    row.match_method = "manual"
    row.match_issue_code = None
    row.candidate_order_ids = None
    row.duplicate_flag = False
    row.manual_reason = payload.reason
    row.matched_by_id = current.id
    row.matched_by_name = current.name
    row.matched_at = now
    record_finance_audit(
        db,
        request,
        current,
        action_code=AUDIT_ACTION,
        object_type="finance_import_batch",
        object_id=str(batch.id),
        object_name=batch.batch_no,
        detail_summary=f"人工匹配回款导入明细 #{row.row_no} 至 {calc.finance.order_no}",
        after={
            "batch_no": batch.batch_no,
            "row_no": row.row_no,
            "finance_order_no": calc.finance.order_no,
            "reason": payload.reason,
        },
    )
    db.flush()
    detail = get_import_batch_detail(db, batch.id)
    db.commit()
    return detail


def update_import_voucher(
    db: Session,
    current: CurrentUser,
    request: Request,
    batch_id: int,
    voucher: UploadFile | None,
) -> FinanceImportBatchDetail:
    upload = storage.read_voucher(voucher)
    if upload is None:
        message = "请选择批次凭证文件"
        raise AppError(
            message,
            code=CODE_FILE_INVALID,
            status_code=422,
            field_errors={"voucher": message},
        )
    batch = _lock_batch(db, batch_id)
    if batch.closed_at is not None:
        raise AppError(MSG_BATCH_CLOSED, code=CODE_BATCH_CLOSED, status_code=409)
    _ensure_latest_writable(db, batch)
    if batch.parse_status != "parsed":
        raise AppError(MSG_NOT_PARSED, code=CODE_NOT_PARSED, status_code=409)
    stored: storage.StoredVoucher | None = None
    old_storage = batch.voucher_storage
    old_key = batch.voucher_key
    try:
        stored = storage.store_voucher(upload)
        now = _now()
        batch.voucher_storage = stored.storage
        batch.voucher_key = stored.key
        batch.voucher_name = stored.name
        batch.voucher_uploaded_at = now
        batch.voucher_uploaded_by_id = current.id
        batch.voucher_uploaded_by_name = current.name
        record_finance_audit(
            db,
            request,
            current,
            action_code=AUDIT_ACTION,
            object_type="finance_import_batch",
            object_id=str(batch.id),
            object_name=batch.batch_no,
            detail_summary=(f"{'替换' if old_key else '上传'}回款导入批次凭证：{batch.batch_no}"),
            after={"batch_no": batch.batch_no, "voucher_name": stored.name},
        )
        db.flush()
        detail = get_import_batch_detail(db, batch.id)
        db.commit()
    except Exception:
        db.rollback()
        if stored is not None:
            storage.remove_voucher(stored.storage, stored.key)
        raise
    if old_storage and old_key:
        storage.remove_voucher(old_storage, old_key)
    return detail


def close_import_batch(
    db: Session, current: CurrentUser, request: Request, batch_id: int
) -> FinanceImportBatchDetail:
    batch = _lock_batch(db, batch_id)
    if batch.closed_at is not None:
        return get_import_batch_detail(db, batch.id)
    _ensure_latest_writable(db, batch)
    if batch.parse_status in ("pending", "parsing"):
        raise AppError(MSG_NOT_PARSED, code=CODE_NOT_PARSED, status_code=409)
    batch.closed_at = _now()
    batch.closed_by_id = current.id
    batch.closed_by_name = current.name
    record_finance_audit(
        db,
        request,
        current,
        action_code=AUDIT_ACTION,
        object_type="finance_import_batch",
        object_id=str(batch.id),
        object_name=batch.batch_no,
        detail_summary=f"关闭回款导入批次：{batch.batch_no}",
        after={"batch_no": batch.batch_no},
    )
    db.flush()
    detail = get_import_batch_detail(db, batch.id)
    db.commit()
    return detail
