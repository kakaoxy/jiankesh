"""财务订单 21 列 xlsx 导出（049 §5.7–5.8）：总览筛选/已选与详情单行共用同一表格生成。"""

import io
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from urllib.parse import quote

from fastapi import Request
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.money_display import yuan_to_wan_value
from app.schemas.finance import FinanceExportScope
from app.services.auth import CurrentUser
from app.services.finance.calc import ZERO, ComputedOrder, q2
from app.services.finance.common import (
    CODE_EXPORT_EMPTY,
    CODE_EXPORT_IDS_INVALID,
    MSG_EXPORT_EMPTY,
    MSG_EXPORT_IDS_INVALID,
    MSG_EXPORT_IDS_MISSING,
    MSG_EXPORT_IDS_REQUIRED,
    load_all_computed,
    load_one_computed,
    record_finance_audit,
)
from app.services.finance.orders import FinanceOrderFilters, filter_calcs

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
SHEET_TITLE = "财务订单"
EXPORT_ACTION = "finance.order.export"

# 第 1 行分组表头（合并单元格）与第 2 行 21 列列名严格按 049 §5.7 顺序。
GROUP_HEADERS: tuple[tuple[str, int, int], ...] = (
    ("订单信息", 1, 9),
    ("对银行应收（积分）", 10, 13),
    ("对员工应付（积分）", 14, 19),
    ("成本（不计入应收应付）", 20, 21),
)
COLUMN_HEADERS: tuple[str, ...] = (
    "财务订单号",
    "按揭订单号",
    "客户姓名",
    "签单机构",
    "签单日期",
    "放款日期",
    "放款商贷额（万元）",
    "销售人",
    "财务订单状态",
    "应收合计（积分）",
    "已收合计（积分）",
    "未收合计（积分）",
    "应收到期日",
    "应付合计（积分）",
    "已付合计（积分）",
    "未付合计（积分）",
    "是否垫付",
    "垫付补贴（积分）",
    "应付到期日",
    "成本金额（元）",
    "成本备注",
)
COLUMN_WIDTHS: tuple[int, ...] = (
    22,
    22,
    14,
    28,
    12,
    12,
    18,
    12,
    12,
    16,
    16,
    16,
    13,
    16,
    16,
    16,
    10,
    16,
    13,
    16,
    28,
)
_NUMBER_FORMAT = "#,##0.00"
_WAN_NUMBER_FORMAT = "#,##0.##"
_WAN_COLUMN = 7
_HEADER_FILL = PatternFill("solid", fgColor="F2F2F2")
_HEADER_FONT = Font(bold=True)
_HEADER_ALIGN = Alignment(horizontal="center", vertical="center", wrap_text=True)
# 仅接受 ASCII 数字：Python 的 \d / int() 会接受全角/阿拉伯-印度数字，导致
# "1٢" 被静默解析成 12，与前端和「逗号分隔正整数」契约不一致。
_POSITIVE_INT_RE = re.compile(r"[1-9][0-9]*")
# XML 1.0 不允许 C0 控制字符（除 \t/\n/\r）与 U+FFFE/U+FFFF 非字符：
# 前者会让 openpyxl 保存抛 IllegalCharacterError，后者虽能写出 ZIP，但 XML 无法解析、
# 生成的 .xlsx 会损坏（Excel/openpyxl 打不开）。两类都必须在写入前清除。
_ILLEGAL_XML_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")


@dataclass(frozen=True)
class ExportFile:
    filename: str
    content: bytes
    content_disposition: str


def content_disposition(filename: str, ascii_name: str) -> str:
    """ASCII 兜底文件名 + RFC 5987 UTF-8 中文文件名。"""
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename, safe='')}"


def _row_values(calc: ComputedOrder) -> list[object]:
    order = calc.order
    return [
        calc.finance.order_no,
        order.order_no or "",
        order.customer_name or "",
        calc.institution_name,
        order.sign_date.isoformat() if order.sign_date is not None else "",
        calc.d0.isoformat() if calc.d0 is not None else "",
        yuan_to_wan_value(calc.base) if calc.disbursed else "",
        order.sales_name or "",
        calc.status_label,
        calc.receivable_total,
        calc.receivable_paid,
        calc.receivable_out,
        calc.receivable_due_date.isoformat() if calc.receivable_due_date is not None else "",
        calc.payable_total,
        calc.payable_paid,
        calc.payable_out,
        "是" if calc.finance.advance_subsidy else "否",
        calc.advance_subsidy_amount,
        calc.payable_due_date.isoformat() if calc.payable_due_date is not None else "",
        q2(order.cost_amount) if order.cost_amount is not None else ZERO,
        order.cost_note or "",
    ]


def _safe_text(value: str) -> str:
    """清除文本中的 XML 1.0 非法字符（C0 控制字符 / U+FFFE、U+FFFF），避免导出 500 或坏文件。"""
    return _ILLEGAL_XML_CHARS_RE.sub("", value)


def build_workbook(calcs: list[ComputedOrder]) -> bytes:
    """生成「财务订单」工作表：两行表头 + 每单一行，金额数值、日期字符串、空值空串。"""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = SHEET_TITLE
    for title, start_col, end_col in GROUP_HEADERS:
        sheet.cell(row=1, column=start_col, value=title)
        if end_col > start_col:
            sheet.merge_cells(start_row=1, start_column=start_col, end_row=1, end_column=end_col)
        for col in range(start_col, end_col + 1):
            cell = sheet.cell(row=1, column=col)
            cell.font = _HEADER_FONT
            cell.fill = _HEADER_FILL
            cell.alignment = _HEADER_ALIGN
    for index, title in enumerate(COLUMN_HEADERS, start=1):
        cell = sheet.cell(row=2, column=index, value=title)
        cell.font = _HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.alignment = _HEADER_ALIGN
    for row_index, calc in enumerate(calcs, start=3):
        for col_index, raw_value in enumerate(_row_values(calc), start=1):
            value = _safe_text(raw_value) if isinstance(raw_value, str) else raw_value
            cell = sheet.cell(row=row_index, column=col_index, value=value)
            if isinstance(value, str):
                # 强制字符串类型：openpyxl 默认把 "=" 开头的文本写成公式单元格，
                # 客户姓名/成本备注等可被构造为公式注入（打开即执行）。
                cell.data_type = "s"
            elif isinstance(value, Decimal):
                cell.number_format = (
                    _WAN_NUMBER_FORMAT if col_index == _WAN_COLUMN else _NUMBER_FORMAT
                )
    for index, width in enumerate(COLUMN_WIDTHS, start=1):
        sheet.column_dimensions[get_column_letter(index)].width = width
    sheet.freeze_panes = "A3"
    stream = io.BytesIO()
    workbook.save(stream)
    return stream.getvalue()


def _parse_ids(raw: str | None) -> list[int]:
    if raw is None or not raw.strip():
        raise AppError(
            MSG_EXPORT_IDS_REQUIRED,
            code=CODE_EXPORT_IDS_INVALID,
            status_code=422,
            field_errors={"ids": MSG_EXPORT_IDS_REQUIRED},
        )
    parsed: list[int] = []
    for token in raw.split(","):
        value = token.strip()
        # 财务订单 id 为 PostgreSQL INTEGER（最多 10 位）；同时拦住超长数字串，
        # 避免 Python 3.12 int() 的 4300 位限制抛 ValueError 导致 500。
        if not _POSITIVE_INT_RE.fullmatch(value) or len(value) > 10:
            raise AppError(
                MSG_EXPORT_IDS_INVALID,
                code=CODE_EXPORT_IDS_INVALID,
                status_code=422,
                field_errors={"ids": MSG_EXPORT_IDS_INVALID},
            )
        number = int(value)
        if number not in parsed:
            parsed.append(number)
    if not parsed:
        raise AppError(
            MSG_EXPORT_IDS_REQUIRED,
            code=CODE_EXPORT_IDS_INVALID,
            status_code=422,
            field_errors={"ids": MSG_EXPORT_IDS_REQUIRED},
        )
    return parsed


def _filters_snapshot(filters: FinanceOrderFilters) -> dict[str, object]:
    return {
        "tab": filters.tab,
        "q": filters.clean_q(),
        "bank_id": filters.bank_id,
        "risk": filters.risk,
        "cost": filters.cost,
        "advance": filters.advance,
    }


def export_orders(
    db: Session,
    current: CurrentUser,
    request: Request,
    filters: FinanceOrderFilters,
    *,
    scope: FinanceExportScope = "filtered",
    ids_raw: str | None = None,
    today: date | None = None,
) -> ExportFile:
    """导出当前筛选全部命中或已选订单（均按默认排序）；写导出审计后提交。"""
    # 导出只使用汇总/状态字段，不需要应付分项与回款明细。
    data, all_calcs = load_all_computed(
        db, today=today, include_receipts=False, build_payable_items=False
    )
    selected_ids: list[int] | None = None
    if scope == "selected":
        ids = _parse_ids(ids_raw)
        by_id = {calc.finance.id: calc for calc in all_calcs}
        if any(order_id not in by_id for order_id in ids):
            raise AppError(
                MSG_EXPORT_IDS_MISSING,
                code=CODE_EXPORT_IDS_INVALID,
                status_code=422,
                field_errors={"ids": MSG_EXPORT_IDS_MISSING},
            )
        selected_ids = sorted(ids, reverse=True)
        calcs = [by_id[order_id] for order_id in selected_ids]
    else:
        calcs = filter_calcs(all_calcs, filters)
    if not calcs:
        raise AppError(MSG_EXPORT_EMPTY, code=CODE_EXPORT_EMPTY, status_code=422)
    content = build_workbook(calcs)
    day = data.today.strftime("%Y%m%d")
    if scope == "selected":
        filename = f"财务订单_已选{len(calcs)}单_{day}.xlsx"
        ascii_name = "finance_orders_selected.xlsx"
        scope_label = "已选"
    else:
        filename = f"财务订单_{day}.xlsx"
        ascii_name = "finance_orders.xlsx"
        scope_label = "当前筛选"
    record_finance_audit(
        db,
        request,
        current,
        action_code=EXPORT_ACTION,
        object_type="finance_order",
        object_id=None,
        object_name=filename,
        detail_summary=f"导出财务订单 {len(calcs)} 张（{scope_label}）",
        after={
            "count": len(calcs),
            "scope": scope,
            "filters": _filters_snapshot(filters),
            "ids": selected_ids,
            "filename": filename,
        },
    )
    db.commit()
    return ExportFile(
        filename=filename,
        content=content,
        content_disposition=content_disposition(filename, ascii_name),
    )


def export_order_detail(
    db: Session,
    current: CurrentUser,
    request: Request,
    finance_order_id: int,
    *,
    today: date | None = None,
) -> ExportFile:
    """导出单张财务订单明细（同 21 列格式、单行）；不存在 404。"""
    data, calc = load_one_computed(db, finance_order_id, today=today)
    content = build_workbook([calc])
    day = data.today.strftime("%Y%m%d")
    finance_no = calc.finance.order_no
    filename = f"{finance_no}_订单明细_{day}.xlsx"
    record_finance_audit(
        db,
        request,
        current,
        action_code=EXPORT_ACTION,
        object_type="finance_order",
        object_id=str(calc.finance.id),
        object_name=finance_no,
        detail_summary=f"导出订单明细 {finance_no}",
        after={
            "finance_order_id": calc.finance.id,
            "finance_no": finance_no,
            "filename": filename,
            "count": 1,
        },
    )
    db.commit()
    return ExportFile(
        filename=filename,
        content=content,
        content_disposition=content_disposition(filename, "finance_order_detail.xlsx"),
    )
