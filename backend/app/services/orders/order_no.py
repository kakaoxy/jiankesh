"""订单编号生成（spec 007 §12.3）。

编号格式 `JK{YYYYMM}{seq:03d}`；单月超过 999 时序号自然扩展为更多位，
如 `JK2026121000`。并发安全依赖两层：
1. `order_number_sequences` 行锁（`SELECT ... FOR UPDATE`）串行化同月取号；
2. `mortgage_orders.order_no` 唯一约束兜底，冲突时重试。

手工指定的编号不写入序号表：自动编号以“订单表该月最大序号 + 1”与
序号表 `last_seq` 的较大值为准，因此手改高号后后续编号会自然收敛。
"""

import re
from datetime import date

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.order import MortgageOrder, OrderNumberSequence

MAX_RETRIES = 3
ORDER_NO_SEQ_MIN_DIGITS = 3
ORDER_NO_RE = re.compile(r"^JK(?P<month>\d{6})(?P<seq>\d{3,})$")


def format_order_no(year_month: str, seq: int) -> str:
    """按 `JK + 年月 + 至少 3 位序号` 格式化。"""
    return f"JK{year_month}{seq:0{ORDER_NO_SEQ_MIN_DIGITS}d}"


def latest_sequence(db: Session, year_month: str) -> int:
    """返回该月已存在的最大序号（订单表与序号表取较大值）。"""
    order_nos = db.scalars(
        select(MortgageOrder.order_no).where(MortgageOrder.order_no.like(f"JK{year_month}%"))
    ).all()
    latest = 0
    for order_no in order_nos:
        match = ORDER_NO_RE.fullmatch((order_no or "").upper())
        if match and match.group("month") == year_month:
            latest = max(latest, int(match.group("seq")))
    sequence = db.scalar(
        select(OrderNumberSequence.last_seq).where(OrderNumberSequence.year_month == year_month)
    )
    return max(latest, sequence or 0)


def peek_order_no(db: Session, sign_date: date) -> str:
    """只读预览下一个自动编号；不占用序号，允许并发过期。"""
    year_month = sign_date.strftime("%Y%m")
    return format_order_no(year_month, latest_sequence(db, year_month) + 1)


def validate_manual_order_no(db: Session, order: MortgageOrder, raw: str, year_month: str) -> str:
    """校验手工指定的订单编号：格式、年月、序号、全库唯一。"""
    normalized = raw.strip().upper()
    match = ORDER_NO_RE.fullmatch(normalized)
    if match is None or int(match.group("seq")) <= 0:
        raise AppError(
            "订单编号格式不正确，应为 JK+签单年月+至少 3 位序号",
            code=42233,
            status_code=422,
        )
    if match.group("month") != year_month:
        raise AppError(
            "订单编号年月需与签单日期一致",
            code=42233,
            status_code=422,
            field_errors={"order_no": "订单编号年月需与签单日期一致"},
        )
    occupied = db.scalar(
        select(MortgageOrder.id).where(
            MortgageOrder.order_no == normalized,
            MortgageOrder.id != order.id,
        )
    )
    if occupied is not None:
        raise AppError(
            "订单编号已被占用，请更换",
            code=40932,
            status_code=409,
            field_errors={"order_no": "订单编号已被占用，请更换"},
        )
    return normalized


def next_order_no(db: Session, year_month: str) -> str:
    """为 `year_month`（YYYYMM）分配下一个订单号；由调用方负责提交事务。"""
    for _ in range(MAX_RETRIES):
        try:
            with db.begin_nested():
                sequence = db.execute(
                    select(OrderNumberSequence)
                    .where(OrderNumberSequence.year_month == year_month)
                    .with_for_update()
                ).scalar_one_or_none()
                if sequence is None:
                    sequence = OrderNumberSequence(year_month=year_month, last_seq=0)
                    db.add(sequence)
                    db.flush()
                sequence.last_seq = max(sequence.last_seq, latest_sequence(db, year_month)) + 1
                db.flush()
                seq = sequence.last_seq
            return format_order_no(year_month, seq)
        except IntegrityError:
            # 并发首次建行或订单号唯一键冲突：回滚保存点后重试。
            continue
    raise AppError("订单编号生成冲突，请重试", code=40931, status_code=409)
