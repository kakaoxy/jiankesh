"""绩效佣金写操作：规则/管理人保存、自动回调、预览一致的汇总结算。"""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.services.performance.core import (
    CODE_INPUT_INVALID,
)

MSG_PREVIEW_STALE = "绩效数据已变化，请重新预览后再确认"
MSG_INPUT = "绩效参数不合法"
MSG_EXACT_INPUT = "请核对输入后再保存"
MSG_MANAGER_FORBIDDEN = "管理人必须是启用的跟单员工"


def _bad(message: str, field: str) -> AppError:
    return AppError(
        message, code=CODE_INPUT_INVALID, status_code=422, field_errors={field: message}
    )


def _acquire_write_lock(db: Session) -> None:
    """所有绩效写路径共用的短事务串行锁，避免汇总结算与自动回调/规则保存交错。"""
    db.execute(text("SELECT pg_advisory_xact_lock(20261218, 1)"))


def _next_id(db: Session, table: str) -> int:
    value = db.execute(
        text("SELECT nextval(pg_get_serial_sequence(:table_name, 'id'))"),
        {"table_name": table},
    ).scalar_one()
    return int(value)


def _money_decimal(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"))


def _same_version(expected: datetime | None, actual: datetime | None) -> bool:
    if expected is None and actual is None:
        return True
    if expected is None or actual is None:
        return False
    expected_utc = expected if expected.tzinfo is not None else expected.replace(tzinfo=UTC)
    actual_utc = actual if actual.tzinfo is not None else actual.replace(tzinfo=UTC)
    return expected_utc.astimezone(UTC) == actual_utc.astimezone(UTC)
