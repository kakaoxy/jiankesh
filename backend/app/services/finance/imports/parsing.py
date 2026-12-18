"""回款导入 Excel 解析（054 §4.1）：只读工作簿，逐行留痕并给出格式异常。"""

import logging
import re
import unicodedata
from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from io import BytesIO
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException

from app.services.banks.common import today_shanghai
from app.services.finance.imports.common import MAX_IMPORT_ROWS

logger = logging.getLogger(__name__)

REQUIRED_HEADERS: tuple[str, ...] = ("主贷人名字", "商贷金额", "结算金额", "银行支行", "回款日期")
_AMOUNT_TEXT_RE = re.compile(r"[0-9]+(?:\.[0-9]{1,2})?")
_DATE_TEXT_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_CENT = Decimal("0.01")
_AMOUNT_MAX = Decimal("999999999999.99")
MAX_IMPORT_ZIP_MEMBERS = 512
MAX_IMPORT_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
MAX_IMPORT_SHEET_ROWS = 10_000
MAX_IMPORT_COLUMNS = 256


class ImportFileError(ValueError):
    """文件级解析失败：消息可直接展示给财务，不包含原始客户 PII。"""


@dataclass
class ParsedRow:
    row_no: int
    raw_client_name: str | None
    raw_loan_amount: str | None
    raw_settlement_amount: str | None
    raw_branch_name: str | None
    raw_received_date: str | None
    client_name: str | None
    loan_amount: Decimal | None
    settlement_amount: Decimal | None
    branch_name: str | None
    received_date: date | None
    data_issue_code: str | None
    data_issue_message: str | None
    duplicate_flag: bool = False
    finance_order_id: int | None = None
    match_method: str | None = None
    match_issue_code: str | None = None
    candidate_order_ids: list[int] | None = None


def normalize_text(value: object) -> str:
    """文本归一（字段清单）：NFKC + 去首尾空白 + 连续空白折叠为一个空格。"""
    text = unicodedata.normalize("NFKC", str(value))
    return re.sub(r"\s+", " ", text).strip()


def _raw(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.isoformat(sep=" ")
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def _is_formula(value: object) -> bool:
    return isinstance(value, str) and value.lstrip().startswith("=")


def _has_content(value: object) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    return True


def _parse_loan(value: object) -> tuple[Decimal | None, str | None]:
    return _parse_amount(value, allow_zero=True, field_name="商贷金额")


def _parse_settlement(value: object) -> tuple[Decimal | None, str | None]:
    return _parse_amount(value, allow_zero=False, field_name="结算金额")


def _parse_amount(
    value: object, *, allow_zero: bool, field_name: str
) -> tuple[Decimal | None, str | None]:
    if value is None:
        return None, f"{field_name}为必填项"
    if isinstance(value, bool):
        return None, f"{field_name}格式非法"
    if _is_formula(value):
        return None, f"{field_name}不支持公式"
    try:
        if isinstance(value, str):
            text = value.strip()
            if not _AMOUNT_TEXT_RE.fullmatch(text):
                return (
                    None,
                    f"{field_name}格式非法（仅支持纯数字，最多 2 位小数，不支持千分位/币种符号）",
                )
            number = Decimal(text)
        elif isinstance(value, (int, float, Decimal)):
            number = Decimal(str(value))
        else:
            return None, f"{field_name}格式非法"
    except (InvalidOperation, ValueError):
        return None, f"{field_name}格式非法"
    if not number.is_finite() or abs(number) > _AMOUNT_MAX:
        return None, f"{field_name}数值超出允许范围"
    if number != number.quantize(_CENT):
        return None, f"{field_name}最多支持 2 位小数，不自动四舍五入"
    if number < 0 or (not allow_zero and number <= 0):
        return None, (f"{field_name}不能小于 0" if allow_zero else f"{field_name}必须大于 0")
    return number.quantize(_CENT), None


def _parse_date(value: object, today: date) -> tuple[date | None, str | None, str | None]:
    if value is None:
        return None, "date_invalid", "回款日期为必填项"
    if _is_formula(value):
        return None, "date_invalid", "回款日期不支持公式"
    parsed: date | None = None
    if isinstance(value, datetime):
        parsed = value.date()
    elif isinstance(value, date):
        parsed = value
    elif isinstance(value, str):
        text = value.strip()
        if _DATE_TEXT_RE.fullmatch(text):
            try:
                parsed = date.fromisoformat(text)
            except ValueError:
                parsed = None
    if parsed is None:
        return None, "date_invalid", "回款日期格式非法（仅支持 Excel 日期或 YYYY-MM-DD）"
    if parsed > today:
        return (
            parsed,
            "date_future",
            f"回款日期 {parsed.isoformat()} 晚于今天，需修正模板后重新上传",
        )
    return parsed, None, None


def parse_workbook(content: bytes, *, today: date | None = None) -> list[ParsedRow]:
    """解析第一张工作表，返回所有非空数据行；文件级问题抛 ImportFileError。"""
    business_today = today or today_shanghai()
    try:
        with ZipFile(BytesIO(content)) as archive:
            members = archive.infolist()
    except (BadZipFile, OSError, ValueError) as exc:
        logger.warning("finance_import_read_failed exc_type=%s", type(exc).__name__)
        raise ImportFileError("无法读取 Excel 文件，请确认上传的是有效的 .xlsx 模板") from exc
    if len(members) > MAX_IMPORT_ZIP_MEMBERS:
        raise ImportFileError("Excel 文件结构过于复杂，超出解析上限")
    if sum(member.file_size for member in members) > MAX_IMPORT_UNCOMPRESSED_BYTES:
        raise ImportFileError("Excel 文件解压后体积超过 100MB 上限")
    try:
        workbook = load_workbook(BytesIO(content), read_only=True, data_only=False)
    except (BadZipFile, InvalidFileException, OSError, ValueError, KeyError) as exc:
        logger.warning("finance_import_read_failed exc_type=%s", type(exc).__name__)
        raise ImportFileError("无法读取 Excel 文件，请确认上传的是有效的 .xlsx 模板") from exc
    except Exception as exc:  # openpyxl/zip 内部异常统一转为可读的文件级错误
        logger.warning("finance_import_read_failed exc_type=%s", type(exc).__name__)
        raise ImportFileError("无法读取 Excel 文件，请确认上传的是有效的 .xlsx 模板") from exc
    try:
        if not workbook.worksheets:
            raise ImportFileError("文件中没有工作表")
        sheet = workbook.worksheets[0]
        # openpyxl 只读模式默认信任工作表 XML 的 <dimension>：声明偏小会漏读数据行，
        # 缺失时 max_row/max_column 为 None 又会绕过范围上限。重置后按实际单元格遍历并自行计数。
        sheet.reset_dimensions()
        row_iter = sheet.iter_rows(min_row=1, values_only=True)
        header_row = next(row_iter, None)
        header_values = header_row or ()
        if len(header_values) > MAX_IMPORT_COLUMNS:
            raise ImportFileError(f"工作表列数超过 {MAX_IMPORT_COLUMNS} 列上限，请整理模板后重试")
        headers = [str(item).strip() if item is not None else "" for item in header_values]
        positions: dict[str, int] = {}
        for required in REQUIRED_HEADERS:
            found = [index for index, value in enumerate(headers) if value == required]
            if not found:
                raise ImportFileError(f"缺少必需列：{required}")
            if len(found) > 1:
                raise ImportFileError(f"必需列重复：{required}")
            positions[required] = found[0]
        rows: list[ParsedRow] = []
        for physical_row, values in enumerate(row_iter, start=2):
            if physical_row > MAX_IMPORT_SHEET_ROWS:
                raise ImportFileError(
                    f"工作表范围超过 {MAX_IMPORT_SHEET_ROWS} 行上限，请清理多余空白行列后重试"
                )
            if len(values) > MAX_IMPORT_COLUMNS:
                raise ImportFileError(
                    f"工作表列数超过 {MAX_IMPORT_COLUMNS} 列上限，请整理模板后重试"
                )
            if not any(_has_content(value) for value in values):
                continue
            if len(rows) >= MAX_IMPORT_ROWS:
                raise ImportFileError(f"数据行超过 {MAX_IMPORT_ROWS} 行上限")
            cells = {
                required: values[index] if index < len(values) else None
                for required, index in positions.items()
            }
            client_value = cells["主贷人名字"]
            branch_value = cells["银行支行"]
            issues: list[tuple[str, str]] = []
            client_name: str | None = None
            if _is_formula(client_value):
                issues.append(("client_invalid", "主贷人名字不支持公式"))
            elif not isinstance(client_value, str):
                issues.append(("client_invalid", "主贷人名字为必填文本，长度 1–50 字"))
            else:
                client_name = normalize_text(client_value)
                if not client_name or len(client_name) > 50:
                    issues.append(("client_invalid", "主贷人名字为必填文本，长度 1–50 字"))
                    client_name = None
            branch_name: str | None = None
            if _is_formula(branch_value):
                issues.append(("branch_invalid", "银行支行不支持公式"))
            elif branch_value is None:
                branch_name = None
            elif isinstance(branch_value, str):
                branch_name = normalize_text(branch_value)
                if len(branch_name) > 200:
                    issues.append(("branch_invalid", "银行支行为必填文本，长度 1–200 字"))
                    branch_name = None
                elif not branch_name:
                    branch_name = None
            else:
                issues.append(("branch_invalid", "银行支行为必填文本，长度 1–200 字"))
            loan_amount, loan_message = _parse_loan(cells["商贷金额"])
            if loan_message:
                issues.append(("loan_amount_invalid", loan_message))
            settlement_amount, settlement_message = _parse_settlement(cells["结算金额"])
            if settlement_message:
                issues.append(("settlement_amount_invalid", settlement_message))
            received_date, date_code, date_message = _parse_date(cells["回款日期"], business_today)
            if date_code and date_message:
                issues.append((date_code, date_message))

            data_issue_code: str | None = None
            data_issue_message: str | None = None
            if issues:
                data_issue_code = issues[0][0]
                data_issue_message = "；".join(message for _, message in issues)[:255]
            rows.append(
                ParsedRow(
                    row_no=len(rows) + 1,
                    raw_client_name=_raw(client_value),
                    raw_loan_amount=_raw(cells["商贷金额"]),
                    raw_settlement_amount=_raw(cells["结算金额"]),
                    raw_branch_name=_raw(branch_value),
                    raw_received_date=_raw(cells["回款日期"]),
                    client_name=client_name,
                    loan_amount=loan_amount,
                    settlement_amount=settlement_amount,
                    branch_name=branch_name,
                    received_date=received_date,
                    data_issue_code=data_issue_code,
                    data_issue_message=data_issue_message,
                )
            )
        if not rows:
            raise ImportFileError("文件中没有可导入的数据行")
        return rows
    finally:
        workbook.close()


def mark_duplicate_rows(rows: list[ParsedRow]) -> None:
    """同批五列归一值完全一致且格式有效的行，全部标记疑似重复。"""
    keys: list[tuple[object, ...] | None] = []
    for row in rows:
        if row.data_issue_code is not None or row.branch_name is None:
            keys.append(None)
        else:
            keys.append(
                (
                    row.client_name,
                    row.branch_name,
                    row.loan_amount,
                    row.settlement_amount,
                    row.received_date,
                )
            )
    counts = Counter(key for key in keys if key is not None)
    for row, key in zip(rows, keys, strict=True):
        row.duplicate_flag = key is not None and counts[key] > 1
