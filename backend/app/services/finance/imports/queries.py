"""回款导入查询映射（054 §5）：批次列表/详情、候选、KPI 与行展示。"""

from collections import defaultdict

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import FinanceReceipt
from app.models.finance_import import FinanceImportBatch, FinanceImportRow
from app.schemas.finance_imports import (
    FinanceImportBatchDetail,
    FinanceImportBatchSummary,
    FinanceImportCandidate,
    FinanceImportCandidateListResponse,
    FinanceImportListResponse,
    FinanceImportMatchedOrder,
    FinanceImportRowResponse,
)
from app.services.banks.common import today_shanghai
from app.services.finance.calc import ZERO, q2
from app.services.finance.imports.common import (
    BATCH_STATUS_LABELS,
    CALIBER_LABELS,
    CODE_BATCH_NOT_FOUND,
    CODE_NOT_PARSED,
    MAX_CANDIDATES,
    MAX_IMPORT_BATCHES,
    MAX_IMPORT_FILE_BYTES,
    MAX_IMPORT_ROWS,
    MSG_BATCH_NOT_FOUND,
    MSG_NOT_PARSED,
    ROW_STATUS_LABELS,
)
from app.services.finance.imports.matching import EvaluatedRow, evaluate_rows, load_active_calcs
from app.services.finance.imports.parsing import normalize_text


def _latest_id(db: Session) -> int | None:
    return db.scalar(select(func.max(FinanceImportBatch.id)))


def _is_read_only(batch: FinanceImportBatch, latest_id: int | None) -> bool:
    return (
        latest_id is None
        or batch.id != latest_id
        or batch.closed_at is not None
        or batch.parse_status != "parsed"
    )


def _batch_status(batch: FinanceImportBatch, total_count: int, posted_count: int) -> str:
    if batch.parse_status == "pending":
        return "pending_parse"
    if batch.parse_status == "parsing":
        return "parsing"
    if batch.parse_status == "failed":
        return "parse_failed"
    if batch.closed_at is not None:
        return "closed" if posted_count > 0 else "cancelled"
    if total_count > 0 and posted_count == total_count:
        return "posted"
    if posted_count > 0:
        return "partial_posted"
    return "pending_review"


def _load_receipts(
    db: Session, batch_ids: list[int]
) -> tuple[dict[int, FinanceReceipt], dict[int, list[FinanceReceipt]]]:
    if not batch_ids:
        return {}, {}
    receipts = list(
        db.scalars(
            select(FinanceReceipt)
            .where(FinanceReceipt.import_batch_id.in_(batch_ids))
            .order_by(FinanceReceipt.id)
        )
    )
    by_row: dict[int, FinanceReceipt] = {}
    by_batch: dict[int, list[FinanceReceipt]] = defaultdict(list)
    for receipt in receipts:
        if receipt.import_row_id is not None:
            by_row[receipt.import_row_id] = receipt
        if receipt.import_batch_id is not None:
            by_batch[receipt.import_batch_id].append(receipt)
    return by_row, by_batch


def _summarize(
    batch: FinanceImportBatch,
    rows: list[FinanceImportRow],
    evaluated: list[EvaluatedRow],
    latest_id: int | None,
) -> FinanceImportBatchSummary:
    read_only = _is_read_only(batch, latest_id)
    total_count = len(rows)
    posted_count = sum(1 for item in evaluated if item.status == "posted")
    ready_count = sum(1 for item in evaluated if item.status == "ready")
    exception_count = sum(1 for item in evaluated if item.status == "exception")
    status = _batch_status(batch, total_count, posted_count)
    return FinanceImportBatchSummary(
        id=batch.id,
        batch_no=batch.batch_no,
        caliber=batch.caliber,  # type: ignore[arg-type]
        caliber_label=CALIBER_LABELS.get(batch.caliber, batch.caliber),
        file_name=batch.file_name,
        file_size=batch.file_size,
        uploaded_by_name=batch.uploaded_by_name,
        uploaded_at=batch.created_at,
        parse_status=batch.parse_status,  # type: ignore[arg-type]
        status=status,  # type: ignore[arg-type]
        status_label=BATCH_STATUS_LABELS.get(status, status),
        total_count=total_count,
        posted_count=posted_count,
        ready_count=ready_count,
        exception_count=exception_count,
        closed_at=batch.closed_at,
        read_only=read_only,
    )


def _matched_order(
    evaluated: EvaluatedRow,
    calcs: dict[int, object],
) -> FinanceImportMatchedOrder | None:
    row = evaluated.row
    calc = calcs.get(row.finance_order_id) if row.finance_order_id else None
    if calc is None:
        return None
    item = evaluated.item
    return FinanceImportMatchedOrder(
        finance_order_id=calc.finance.id,
        finance_no=calc.finance.order_no,
        order_no=calc.order.order_no or "",
        client_name=calc.order.customer_name,
        institution_name=calc.institution_name,
        loan_amount=calc.base,
        item_name=item.name if item is not None else None,
        item_total=item.total if item is not None else None,
        item_outstanding=item.outstanding if item is not None else None,
        difference_amount=evaluated.difference,
    )


def _row_response(
    evaluated: EvaluatedRow,
    calcs: dict[int, object],
) -> FinanceImportRowResponse:
    row = evaluated.row
    candidate_ids = list(row.candidate_order_ids or [])
    candidate_nos: list[str] = []
    for candidate_id in candidate_ids[:5]:
        calc = calcs.get(candidate_id)
        if calc is not None:
            candidate_nos.append(calc.finance.order_no)
    receipt = evaluated.receipt
    return FinanceImportRowResponse(
        id=row.id,
        row_no=row.row_no,
        raw_client_name=row.raw_client_name,
        raw_loan_amount=row.raw_loan_amount,
        raw_settlement_amount=row.raw_settlement_amount,
        raw_branch_name=row.raw_branch_name,
        raw_received_date=row.raw_received_date,
        client_name=row.client_name,
        loan_amount=row.loan_amount,
        settlement_amount=row.settlement_amount,
        branch_name=row.branch_name,
        received_date=row.received_date,
        status=evaluated.status,  # type: ignore[arg-type]
        status_label=ROW_STATUS_LABELS.get(evaluated.status, evaluated.status),
        exception_code=evaluated.code if evaluated.status == "exception" else None,
        exception_label=evaluated.label if evaluated.status == "exception" else None,
        exception_message=evaluated.message if evaluated.status == "exception" else None,
        can_manual_match=evaluated.can_manual_match,
        is_manual=row.match_method == "manual",
        matched_order=_matched_order(evaluated, calcs),
        candidate_order_nos=candidate_nos,
        candidate_count=len(candidate_ids),
        receipt_no=receipt.receipt_no if receipt is not None else None,
        posted_at=receipt.created_at if receipt is not None else None,
    )


def get_import_batch_detail(db: Session, batch_id: int) -> FinanceImportBatchDetail:
    if batch_id < 1 or batch_id > 2_147_483_647:
        raise AppError(MSG_BATCH_NOT_FOUND, code=CODE_BATCH_NOT_FOUND, status_code=404)
    batch = db.get(FinanceImportBatch, batch_id)
    if batch is None:
        raise AppError(MSG_BATCH_NOT_FOUND, code=CODE_BATCH_NOT_FOUND, status_code=404)
    latest_id = _latest_id(db)
    read_only = _is_read_only(batch, latest_id)
    all_rows = list(
        db.scalars(
            select(FinanceImportRow)
            .where(FinanceImportRow.batch_id == batch.id)
            .order_by(FinanceImportRow.row_no)
        )
    )
    rows = all_rows if batch.parse_status == "parsed" else []
    receipts_by_row, receipts_by_batch = _load_receipts(db, [batch.id])
    receipt_rows = receipts_by_batch.get(batch.id, [])
    candidate_ids = {
        candidate_id for row in rows for candidate_id in (row.candidate_order_ids or [])
    }
    calc_ids = {row.finance_order_id for row in rows if row.finance_order_id} | candidate_ids
    calcs = load_active_calcs(db, calc_ids) if calc_ids else {}
    evaluated = (
        evaluate_rows(rows, batch, calcs, receipts_by_row, editable=not read_only)
        if batch.parse_status == "parsed"
        else []
    )
    summary = _summarize(batch, rows, evaluated, latest_id)
    ready = [item for item in evaluated if item.status == "ready"]
    confirm_total = q2(sum((item.row.settlement_amount or ZERO for item in ready), ZERO))
    confirm_orders = {item.row.finance_order_id for item in ready if item.row.finance_order_id}
    posted_total = q2(sum((receipt.amount for receipt in receipt_rows), ZERO))
    matched_rows = [row for row in rows if row.finance_order_id is not None]
    return FinanceImportBatchDetail(
        **summary.model_dump(),
        parse_error=batch.parse_error,
        parse_attempt=batch.parse_attempt,
        parse_started_at=batch.parse_started_at,
        parse_finished_at=batch.parse_finished_at,
        closed_by_name=batch.closed_by_name,
        voucher_name=batch.voucher_name,
        voucher_uploaded_at=batch.voucher_uploaded_at,
        voucher_uploaded_by_name=batch.voucher_uploaded_by_name,
        rows=[_row_response(item, calcs) for item in evaluated],
        matched_row_count=len(matched_rows),
        matched_order_count=len({row.finance_order_id for row in matched_rows}),
        unmatched_row_count=len(rows) - len(matched_rows),
        confirm_count=len(ready),
        confirm_total=confirm_total,
        confirm_item_count=len(ready),
        confirm_order_count=len(confirm_orders),
        excluded_count=sum(1 for item in evaluated if item.status == "exception"),
        posted_total=posted_total,
        today=today_shanghai(),
    )


def list_import_batches(db: Session) -> FinanceImportListResponse:
    batches = list(
        db.scalars(
            select(FinanceImportBatch)
            .order_by(FinanceImportBatch.id.desc())
            .limit(MAX_IMPORT_BATCHES)
        )
    )
    latest_id = batches[0].id if batches else None
    batch_ids = [batch.id for batch in batches]
    rows_by_batch: dict[int, list[FinanceImportRow]] = defaultdict(list)
    all_rows: list[FinanceImportRow] = []
    if batch_ids:
        all_rows = list(
            db.scalars(
                select(FinanceImportRow)
                .where(FinanceImportRow.batch_id.in_(batch_ids))
                .order_by(FinanceImportRow.batch_id, FinanceImportRow.row_no)
            )
        )
        for row in all_rows:
            rows_by_batch[row.batch_id].append(row)
    receipts_by_row, _ = _load_receipts(db, batch_ids)
    candidate_ids = {
        candidate_id for row in all_rows for candidate_id in (row.candidate_order_ids or [])
    }
    parsed_rows = [
        row
        for row in all_rows
        if row.batch_id in {batch.id for batch in batches if batch.parse_status == "parsed"}
    ]
    finance_ids = {
        row.finance_order_id for row in parsed_rows if row.finance_order_id
    } | candidate_ids
    calcs = load_active_calcs(db, finance_ids) if finance_ids else {}
    items: list[FinanceImportBatchSummary] = []
    for batch in batches:
        rows = rows_by_batch.get(batch.id, []) if batch.parse_status == "parsed" else []
        evaluated = (
            evaluate_rows(
                rows,
                batch,
                calcs,
                receipts_by_row,
                editable=not _is_read_only(batch, latest_id),
            )
            if batch.parse_status == "parsed"
            else []
        )
        items.append(_summarize(batch, rows, evaluated, latest_id))
    return FinanceImportListResponse(
        items=items,
        latest_id=latest_id,
        max_file_bytes=MAX_IMPORT_FILE_BYTES,
        max_rows=MAX_IMPORT_ROWS,
    )


def list_import_candidates(
    db: Session, batch_id: int, query: str | None
) -> FinanceImportCandidateListResponse:
    if batch_id < 1 or batch_id > 2_147_483_647:
        raise AppError(MSG_BATCH_NOT_FOUND, code=CODE_BATCH_NOT_FOUND, status_code=404)
    batch = db.get(FinanceImportBatch, batch_id)
    if batch is None:
        raise AppError(MSG_BATCH_NOT_FOUND, code=CODE_BATCH_NOT_FOUND, status_code=404)
    if batch.parse_status != "parsed":
        raise AppError(MSG_NOT_PARSED, code=CODE_NOT_PARSED, status_code=409)
    needle = normalize_text(query or "").casefold()
    matched: list[FinanceImportCandidate] = []
    for calc in sorted(
        load_active_calcs(db).values(), key=lambda item: item.finance.id, reverse=True
    ):
        if not calc.disbursed:
            continue
        item = next(
            (candidate for candidate in calc.receivables if candidate.key == batch.caliber), None
        )
        if item is None or item.outstanding <= 0:
            continue
        haystack = normalize_text(
            " ".join(
                [
                    calc.finance.order_no or "",
                    calc.order.order_no or "",
                    calc.order.customer_name or "",
                    calc.institution_name or "",
                ]
            )
        ).casefold()
        if needle and needle not in haystack:
            continue
        matched.append(
            FinanceImportCandidate(
                finance_order_id=calc.finance.id,
                finance_no=calc.finance.order_no,
                order_no=calc.order.order_no or "",
                client_name=calc.order.customer_name,
                institution_name=calc.institution_name,
                loan_amount=calc.base,
                item_name=item.name,
                item_total=item.total,
                item_outstanding=item.outstanding,
            )
        )
    total = len(matched)
    return FinanceImportCandidateListResponse(items=matched[:MAX_CANDIDATES], total=total)
