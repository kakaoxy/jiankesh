"""回款导入后台解析任务（054 §5.3）：独立会话、按 attempt 围栏，旧任务不覆盖新结果。"""

import logging
from datetime import UTC, datetime

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.core.db import SessionLocal
from app.models.finance_import import FinanceImportBatch, FinanceImportRow
from app.services.finance import storage
from app.services.finance.imports.common import MAX_IMPORT_FILE_BYTES
from app.services.finance.imports.matching import assign_parsed_rows
from app.services.finance.imports.parsing import (
    ImportFileError,
    mark_duplicate_rows,
    parse_workbook,
)

logger = logging.getLogger(__name__)

# 测试通过替换该工厂避免后台任务读写开发库；生产保持 app.core.db.SessionLocal。
session_factory: sessionmaker[Session] = SessionLocal

MSG_PARSE_GENERIC = "解析失败，请重新上传或稍后重试"
MSG_PARSE_STORAGE = "读取上传文件失败，请重新上传"


def _now() -> datetime:
    return datetime.now(UTC)


def _fail_batch(batch_id: int, attempt: int, message: str) -> None:
    try:
        with session_factory() as db:
            db.execute(
                update(FinanceImportBatch)
                .where(
                    FinanceImportBatch.id == batch_id,
                    FinanceImportBatch.parse_attempt == attempt,
                    FinanceImportBatch.parse_status.in_(("pending", "parsing")),
                )
                .values(
                    parse_status="failed",
                    parse_error=message[:1000],
                    parse_finished_at=_now(),
                )
            )
            db.commit()
    except Exception as exc:  # pragma: no cover - 数据库不可用只能记录
        logger.warning(
            "finance_import_parse_fail_mark_error batch_id=%s exc_type=%s",
            batch_id,
            type(exc).__name__,
        )


def run_import_parse(batch_id: int, attempt: int) -> None:
    """解析一个刚置为 pending 的批次；所有失败转为批次 parse_failed，不抛给请求线程。"""
    db = session_factory()
    try:
        claimed = db.execute(
            update(FinanceImportBatch)
            .where(
                FinanceImportBatch.id == batch_id,
                FinanceImportBatch.parse_attempt == attempt,
                FinanceImportBatch.parse_status == "pending",
            )
            .values(parse_status="parsing", parse_started_at=_now(), parse_error=None)
        )
        db.commit()
        if claimed.rowcount != 1:
            return
        batch = db.get(FinanceImportBatch, batch_id)
        if batch is None:
            return
        try:
            content = storage.read_import_original(batch.original_storage, batch.original_key)
        except Exception as exc:
            logger.warning(
                "finance_import_parse_storage_error batch_id=%s exc_type=%s",
                batch_id,
                type(exc).__name__,
            )
            _fail_batch(batch_id, attempt, MSG_PARSE_STORAGE)
            return
        if len(content) > MAX_IMPORT_FILE_BYTES:
            _fail_batch(batch_id, attempt, "文件超过 10MB 上限")
            return
        try:
            rows = parse_workbook(content)
            mark_duplicate_rows(rows)
            assign_parsed_rows(db, rows)
        except ImportFileError as exc:
            db.rollback()
            _fail_batch(batch_id, attempt, str(exc) or MSG_PARSE_GENERIC)
            return
        except Exception as exc:
            logger.warning(
                "finance_import_parse_error batch_id=%s exc_type=%s",
                batch_id,
                type(exc).__name__,
            )
            db.rollback()
            _fail_batch(batch_id, attempt, MSG_PARSE_GENERIC)
            return

        current = db.scalar(
            select(FinanceImportBatch).where(FinanceImportBatch.id == batch_id).with_for_update()
        )
        if current is None or current.parse_attempt != attempt or current.parse_status != "parsing":
            db.rollback()
            return
        db.execute(delete(FinanceImportRow).where(FinanceImportRow.batch_id == batch_id))
        for parsed in rows:
            db.add(
                FinanceImportRow(
                    batch_id=batch_id,
                    row_no=parsed.row_no,
                    raw_client_name=parsed.raw_client_name,
                    raw_loan_amount=parsed.raw_loan_amount,
                    raw_settlement_amount=parsed.raw_settlement_amount,
                    raw_branch_name=parsed.raw_branch_name,
                    raw_received_date=parsed.raw_received_date,
                    client_name=parsed.client_name,
                    loan_amount=parsed.loan_amount,
                    settlement_amount=parsed.settlement_amount,
                    branch_name=parsed.branch_name,
                    received_date=parsed.received_date,
                    data_issue_code=parsed.data_issue_code,
                    data_issue_message=parsed.data_issue_message,
                    finance_order_id=parsed.finance_order_id,
                    match_method=parsed.match_method,
                    match_issue_code=parsed.match_issue_code,
                    candidate_order_ids=parsed.candidate_order_ids,
                    duplicate_flag=parsed.duplicate_flag,
                )
            )
        current.parse_status = "parsed"
        current.parse_error = None
        current.parse_finished_at = _now()
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning(
            "finance_import_parse_unhandled batch_id=%s exc_type=%s",
            batch_id,
            type(exc).__name__,
        )
        _fail_batch(batch_id, attempt, MSG_PARSE_GENERIC)
    finally:
        db.close()
