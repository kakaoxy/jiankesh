"""回款导入确认入账（054 §6）：整批一把事务、锁后重算、全有或全无。"""

from datetime import UTC, datetime
from decimal import Decimal

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import FinanceReceipt, FinanceReceivableSettlement
from app.models.finance_import import FinanceImportRow
from app.schemas.finance_imports import FinanceImportBatchDetail, FinanceImportConfirmRequest
from app.services.auth import CurrentUser
from app.services.finance.common import (
    lock_finance_orders_for_write,
    record_finance_audit,
)
from app.services.finance.imports.commands import (
    AUDIT_ACTION,
    _ensure_latest_writable,
    _lock_batch,
)
from app.services.finance.imports.common import (
    CODE_BATCH_CLOSED,
    CODE_CONFLICT,
    CODE_NOT_PARSED,
    CODE_STALE,
    MSG_BATCH_CLOSED,
    MSG_CONFLICT,
    MSG_NOT_PARSED,
    MSG_STALE,
)
from app.services.finance.imports.matching import (
    calcs_for_locked_orders,
    evaluate_rows,
    load_active_calcs,
)
from app.services.finance.imports.queries import (
    _load_receipts,
    get_import_batch_detail,
)
from app.services.finance.write_helpers import _next_id

RECEIPT_AUDIT_ACTION = "finance.receipt.create"


def _conflict(message: str = MSG_STALE) -> AppError:
    return AppError(message, code=CODE_STALE, status_code=409)


def confirm_import_batch(
    db: Session,
    current: CurrentUser,
    request: Request,
    batch_id: int,
    payload: FinanceImportConfirmRequest | None = None,
) -> FinanceImportBatchDetail:
    batch = _lock_batch(db, batch_id)
    if batch.closed_at is not None:
        raise AppError(MSG_BATCH_CLOSED, code=CODE_BATCH_CLOSED, status_code=409)
    _ensure_latest_writable(db, batch)
    if batch.parse_status != "parsed":
        raise AppError(MSG_NOT_PARSED, code=CODE_NOT_PARSED, status_code=409)
    rows = list(
        db.scalars(
            select(FinanceImportRow)
            .where(FinanceImportRow.batch_id == batch.id)
            .order_by(FinanceImportRow.row_no)
        )
    )
    receipts_by_row, _ = _load_receipts(db, [batch.id])
    referenced = {row.finance_order_id for row in rows if row.finance_order_id}
    calcs = load_active_calcs(db, referenced) if referenced else {}
    evaluated = evaluate_rows(rows, batch, calcs, receipts_by_row, editable=True)
    ready = [item for item in evaluated if item.status == "ready"]
    actual_pairs = {(item.row.id, item.row.finance_order_id) for item in ready}
    if payload is not None:
        expected_pairs = {
            (expected.row_id, expected.finance_order_id) for expected in payload.expected_rows
        }
        if expected_pairs != actual_pairs:
            raise _conflict()
    else:
        expected_pairs = actual_pairs
    if not ready:
        detail = get_import_batch_detail(db, batch.id)
        db.commit()
        return detail

    finance_ids = sorted({item.row.finance_order_id for item in ready if item.row.finance_order_id})
    try:
        locked_finance, locked_orders = lock_finance_orders_for_write(db, finance_ids)
        fresh_calcs = calcs_for_locked_orders(db, locked_finance, locked_orders)
    except AppError as exc:
        db.rollback()
        raise _conflict() from exc
    selected_rows = [item.row for item in ready]
    fresh = evaluate_rows(selected_rows, batch, fresh_calcs, receipts_by_row, editable=True)
    if any(item.status != "ready" for item in fresh) or any(
        item.calc is None or item.item is None for item in fresh
    ):
        db.rollback()
        raise _conflict()
    fresh_pairs = {
        (item.row.id, item.row.finance_order_id) for item in fresh if item.status == "ready"
    }
    if fresh_pairs != expected_pairs:
        db.rollback()
        raise _conflict()

    now = datetime.now(UTC)
    total = Decimal("0.00")
    created_count = 0
    try:
        for item in fresh:
            row = item.row
            calc = item.calc
            receivable = item.item
            assert calc is not None and receivable is not None and row.finance_order_id is not None
            assert row.received_date is not None
            receipt_id = _next_id(db, "finance_receipts")
            receipt_no = f"RC-{row.received_date:%Y%m%d}-{receipt_id:04d}"
            receipt = FinanceReceipt(
                id=receipt_id,
                receipt_no=receipt_no,
                finance_order_id=calc.finance.id,
                amount=row.settlement_amount,
                received_date=row.received_date,
                remark=None,
                voucher_storage=None,
                voucher_key=None,
                voucher_name=None,
                import_batch_id=batch.id,
                import_row_id=row.id,
                operator_id=current.id,
                operator_name=current.name,
                created_at=now,
            )
            db.add(receipt)
            db.add(
                FinanceReceivableSettlement(
                    finance_order_id=calc.finance.id,
                    item_key=receivable.key,
                    item_name=receivable.name,
                    amount=receivable.total,
                    receipt_id=receipt_id,
                    settled_at=now,
                )
            )
            record_finance_audit(
                db,
                request,
                current,
                action_code=RECEIPT_AUDIT_ACTION,
                object_type="finance_order",
                object_id=str(calc.finance.id),
                object_name=calc.finance.order_no,
                detail_summary=(
                    f"银行回款导入：{receipt_no} · {row.settlement_amount:.2f} 积分 · "
                    f"{batch.batch_no} 行 #{row.row_no}"
                ),
                after={
                    "receipt_no": receipt_no,
                    "amount": f"{row.settlement_amount:.2f}",
                    "item_keys": [receivable.key],
                    "import_batch_no": batch.batch_no,
                    "import_row_no": row.row_no,
                },
            )
            total += row.settlement_amount or Decimal("0.00")
            created_count += 1
        record_finance_audit(
            db,
            request,
            current,
            action_code=AUDIT_ACTION,
            object_type="finance_import_batch",
            object_id=str(batch.id),
            object_name=batch.batch_no,
            detail_summary=(
                f"确认回款导入入账：{batch.batch_no} · {created_count} 行 · {total:.2f} 积分"
            ),
            after={
                "batch_no": batch.batch_no,
                "row_nos": [item.row.row_no for item in fresh],
                "amount": f"{total:.2f}",
            },
        )
        db.flush()
        if batch.caliber == "company_pub":
            from app.services.performance.writes import reconcile_performance

            reconcile_performance(
                db,
                reason=f"回款导入确认：{batch.batch_no}",
                current=current,
                request=request,
            )
        detail = get_import_batch_detail(db, batch.id)
        db.commit()
        return detail
    except IntegrityError as exc:
        db.rollback()
        raise AppError(MSG_CONFLICT, code=CODE_CONFLICT, status_code=409) from exc
    except Exception:
        db.rollback()
        raise
