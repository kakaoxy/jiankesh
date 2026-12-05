"""订单编号生成（spec 007 §12.3）。

编号格式 `JK{YYYYMM}{seq:03d}`。并发安全依赖两层：
1. `order_number_sequences` 行锁（`SELECT ... FOR UPDATE`）串行化同月取号；
2. `mortgage_orders.order_no` 唯一约束兜底，冲突时重试。
"""

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.order import OrderNumberSequence

MAX_RETRIES = 3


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
                sequence.last_seq += 1
                db.flush()
                seq = sequence.last_seq
            return f"JK{year_month}{seq:03d}"
        except IntegrityError:
            # 并发首次建行时唯一键冲突：回滚保存点后重读已存在的序列行。
            continue
    raise AppError("订单编号生成冲突，请重试", code=40931, status_code=409)
