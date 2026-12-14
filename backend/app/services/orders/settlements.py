"""销售个人结算确认（032 D4/§7）：按单个人标记，不改财务订单。"""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.schemas.order import OrderResponse
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.orders.common import order_or_404, serialize_order

MSG_FORBIDDEN = "无访问权限"
MSG_NOT_DISBURSED = "订单未放款，不能标记结算"


def mark_personal_settled(
    db: Session, current: CurrentUser, order_id: int, request: Request
) -> OrderResponse:
    """本人订单标记个人结算：已放款可标、一次确认不可撤销、重复请求幂等。"""
    order = order_or_404(db, order_id, for_update=True)
    if order.sales_id != current.id:
        raise AppError(MSG_FORBIDDEN, code=40301, status_code=403)
    if order.personal_settled_at is not None:
        return serialize_order(db, order, with_relations=True, sales_view=True, current=current)
    if order.stage not in ("disbursed", "done"):
        raise AppError(MSG_NOT_DISBURSED, code=40930, status_code=409)

    now = datetime.now(UTC)
    order.personal_settled_at = now
    order.personal_settled_by = current.id
    order.personal_settled_by_name = current.name
    record_audit(
        db,
        request,
        action_code="order.personal_settlement.create",
        result="success",
        actor=current,
        object_type="mortgage_order",
        object_id=str(order.id),
        object_name=order.order_no or order.appointment_no,
        detail_summary="销售个人确认结算",
        after={"personal_settled_at": now.isoformat(), "personal_settled_by": str(current.id)},
    )
    db.commit()
    db.refresh(order)
    return serialize_order(db, order, with_relations=True, sales_view=True, current=current)
