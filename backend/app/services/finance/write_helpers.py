"""财务订单写操作的输入校验与取号辅助：备注、金额、日期、单据号序列与唯一冲突判定。"""

import re
from datetime import date
from decimal import Decimal, InvalidOperation

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.services.banks.common import today_shanghai
from app.services.finance.calc import q2
from app.services.finance.common import CODE_INPUT_INVALID

MSG_REMARK_TOO_LONG = "备注不能超过 200 个字符"
MSG_REMARK_INVALID = "备注包含不支持的字符"
MSG_AMOUNT_FORMAT = "请输入正确的积分数值（最多两位小数）"
MSG_AMOUNT_MAX = Decimal("999999999999.99")
# 仅接受普通小数或规范千分位（`,` 或单个空格分组，1–3 位 + 若干 3 位）；不得通过删除
# 逗号/空格把 "1,2,3"、"1 2 3" 静默改写成 123。与前端 checkAmount 一致：不收 `+`，负号
# 保留用于返回「本次付款积分需大于 0」。
_AMOUNT_RE = re.compile(
    r"-?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,3}(?: [0-9]{3})+)(?:\.[0-9]{1,2})?"
)


def _next_id(db: Session, table: str) -> int:
    """先取序列值再插入，用于回填 `RC-/PAY-YYYYMMDD-{id:04d}` 单号（列 NOT NULL UNIQUE）。"""
    value = db.execute(
        text("SELECT nextval(pg_get_serial_sequence(:table_name, 'id'))"),
        {"table_name": table},
    ).scalar_one()
    return int(value)


def _is_unique_violation(exc: IntegrityError) -> bool:
    orig = exc.orig
    return getattr(orig, "sqlstate", None) == "23505" or getattr(orig, "pgcode", None) == "23505"


def _clean_remark(remark: str | None) -> str | None:
    if remark is None:
        return None
    trimmed = remark.strip()
    if len(trimmed) > 200:
        raise AppError(
            MSG_REMARK_TOO_LONG,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"remark": MSG_REMARK_TOO_LONG},
        )
    if "\x00" in trimmed:
        # PostgreSQL text 不接受 NUL：不拦截会在 flush 时抛 DataError → 500；显式拒绝，
        # 不静默删除/改写用户备注。
        raise AppError(
            MSG_REMARK_INVALID,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"remark": MSG_REMARK_INVALID},
        )
    return trimmed or None


def _check_not_future(value: date, message: str, field: str) -> None:
    if value > today_shanghai():
        raise AppError(
            message, code=CODE_INPUT_INVALID, status_code=422, field_errors={field: message}
        )


def _parse_amount(raw: str) -> Decimal:
    text_value = (raw or "").strip()
    if not _AMOUNT_RE.fullmatch(text_value):
        raise AppError(
            MSG_AMOUNT_FORMAT,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"amount": MSG_AMOUNT_FORMAT},
        )
    try:
        value = Decimal(text_value.replace(",", "").replace(" ", ""))
    except InvalidOperation:
        raise AppError(
            MSG_AMOUNT_FORMAT,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"amount": MSG_AMOUNT_FORMAT},
        ) from None
    if not value.is_finite() or abs(value) > MSG_AMOUNT_MAX:
        raise AppError(
            MSG_AMOUNT_FORMAT,
            code=CODE_INPUT_INVALID,
            status_code=422,
            field_errors={"amount": MSG_AMOUNT_FORMAT},
        )
    return q2(value)


def _clean_item_keys(item_keys: list[str]) -> list[str]:
    # 保序去重；dict.fromkeys 为 O(n)，避免大量重复 item_keys 退化为 O(n²)。
    return list(dict.fromkeys(key for raw in item_keys if (key := (raw or "").strip())))
