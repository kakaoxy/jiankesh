"""回款导入 xlsx 模板与异常报告（054 §4.1/§5.2/§7）。"""

import re
from io import BytesIO

from openpyxl import Workbook
from openpyxl.cell.cell import Cell
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.finance_import import FinanceImportBatch, FinanceImportRow
from app.services.finance.export import ExportFile, content_disposition
from app.services.finance.imports.common import (
    CODE_BATCH_NOT_FOUND,
    CODE_NO_EXCEPTIONS,
    CODE_NOT_PARSED,
    MSG_BATCH_NOT_FOUND,
    MSG_NO_EXCEPTIONS,
    MSG_NOT_PARSED,
)
from app.services.finance.imports.matching import EvaluatedRow, evaluate_rows, load_active_calcs

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
TEMPLATE_FILE_NAME = "回款导入模板.xlsx"
TEMPLATE_SHEET = "回款导入模板"
INSTRUCTION_SHEET = "填写说明"
ERROR_SHEET = "异常明细"
TEMPLATE_HEADERS: tuple[str, ...] = ("主贷人名字", "商贷金额", "结算金额", "银行支行", "回款日期")
ERROR_HEADERS: tuple[str, ...] = (
    "行号",
    "主贷人名字",
    "商贷金额",
    "结算金额",
    "银行支行",
    "回款日期",
    "异常类型",
    "异常原因",
)

_HEADER_FILL = PatternFill("solid", fgColor="F2F2F2")
_HEADER_FONT = Font(bold=True)
_HEADER_ALIGN = Alignment(horizontal="center", vertical="center", wrap_text=True)
_ILLEGAL_XML_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")


def _safe_text(value: object | None) -> str:
    if value is None:
        return ""
    return _ILLEGAL_XML_CHARS_RE.sub("", str(value))


def _put_text(cell: Cell, value: object | None) -> None:
    """强制文本写入：即使以 = + - @ 开头也不成为公式。"""
    cell.value = _safe_text(value)
    cell.data_type = "s"


def _style_header(sheet: object, columns: int) -> None:
    for col in range(1, columns + 1):
        cell = sheet.cell(row=1, column=col)  # type: ignore[attr-defined]
        cell.fill = _HEADER_FILL
        cell.font = _HEADER_FONT
        cell.alignment = _HEADER_ALIGN


def _to_bytes(workbook: Workbook) -> bytes:
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def build_import_template() -> ExportFile:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = TEMPLATE_SHEET
    for col, header in enumerate(TEMPLATE_HEADERS, start=1):
        _put_text(sheet.cell(row=1, column=col), header)
    _style_header(sheet, len(TEMPLATE_HEADERS))
    for col, width in enumerate((20, 18, 18, 32, 16), start=1):
        sheet.column_dimensions[get_column_letter(col)].width = width
    sheet.freeze_panes = "A2"

    instructions = workbook.create_sheet(INSTRUCTION_SHEET)
    lines = (
        "回款导入模板填写说明",
        "1. 只读取第一张工作表；首行五列列名与顺序固定，不能改名、缺列或重复。",
        "2. 主贷人名字：必填文本，去首尾空白并规范空白后 1–50 字。",
        "3. 商贷金额：必填，人民币元，≥ 0，最多 2 位小数；不支持千分位、币种符号或公式。",
        "4. 结算金额：必填，人民币元，> 0，最多 2 位小数；不支持千分位、币种符号或公式。",
        "5. 银行支行：必填文本，1–200 字；填机构全称或机构名，需能唯一解析，否则进入异常。",
        "6. 回款日期：必填；Excel 日期或 YYYY-MM-DD 文本；不得晚于今天。",
        "7. 本批口径不在模板中填写，请在系统上传前从对公、对私、对公补贴、阶段政策、"
        "特别政策中五选一；一批仅一种口径，上传后不可更改。",
        "8. 仅支持 .xlsx，单文件 ≤ 10MB，非空数据行 ≤ 2000；空行忽略，额外列忽略。",
        "9. 每行按本批口径对应的未结项整项校验，结算金额须恰好相等；不拆项、不自动分配。",
    )
    for row_index, line in enumerate(lines, start=1):
        cell = instructions.cell(row=row_index, column=1)
        _put_text(cell, line)
        cell.alignment = Alignment(wrap_text=True, vertical="top")
    instructions.column_dimensions["A"].width = 110
    return ExportFile(
        filename=TEMPLATE_FILE_NAME,
        content=_to_bytes(workbook),
        content_disposition=content_disposition(TEMPLATE_FILE_NAME, "finance_import_template.xlsx"),
    )


def build_error_report(batch: FinanceImportBatch, evaluated: list[EvaluatedRow]) -> ExportFile:
    exceptions = [item for item in evaluated if item.status == "exception"]
    if not exceptions:
        raise AppError(MSG_NO_EXCEPTIONS, code=CODE_NO_EXCEPTIONS, status_code=422)
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = ERROR_SHEET
    for col, header in enumerate(ERROR_HEADERS, start=1):
        _put_text(sheet.cell(row=1, column=col), header)
    _style_header(sheet, len(ERROR_HEADERS))
    for row_idx, item in enumerate(exceptions, start=2):
        row = item.row
        values = (
            row.row_no,
            row.raw_client_name,
            row.raw_loan_amount,
            row.raw_settlement_amount,
            row.raw_branch_name,
            row.raw_received_date,
            item.label or "",
            item.message or "",
        )
        for col, value in enumerate(values, start=1):
            cell = sheet.cell(row=row_idx, column=col)
            _put_text(cell, value)
    for col, width in enumerate((8, 18, 16, 16, 30, 16, 22, 60), start=1):
        sheet.column_dimensions[get_column_letter(col)].width = width
    sheet.freeze_panes = "A2"
    filename = f"回款导入异常明细_{batch.batch_no}.xlsx"
    return ExportFile(
        filename=filename,
        content=_to_bytes(workbook),
        content_disposition=content_disposition(
            filename, f"finance_import_errors_{batch.batch_no}.xlsx"
        ),
    )


def build_import_error_report(db: Session, batch_id: int) -> ExportFile:
    """读取批次当前异常行并生成下载文件（服务编排，router 不直接查询）。"""
    from app.services.finance.imports.queries import _load_receipts

    if batch_id < 1 or batch_id > 2_147_483_647:
        raise AppError(MSG_BATCH_NOT_FOUND, code=CODE_BATCH_NOT_FOUND, status_code=404)
    batch = db.get(FinanceImportBatch, batch_id)
    if batch is None:
        raise AppError(MSG_BATCH_NOT_FOUND, code=CODE_BATCH_NOT_FOUND, status_code=404)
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
    calc_ids = {row.finance_order_id for row in rows if row.finance_order_id}
    calcs = load_active_calcs(db, calc_ids) if calc_ids else {}
    evaluated = evaluate_rows(rows, batch, calcs, receipts_by_row, editable=False)
    return build_error_report(batch, evaluated)
