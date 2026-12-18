"""订单终止：取消与完结。"""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.schemas.order import OrderCancelRequest, OrderResponse
from app.services.auth import CurrentUser
from app.services.orders.common import (
    add_event,
    can_view_full,
    ensure_order_writable,
    order_or_404,
    order_snapshot,
    record_order_audit,
    sales_view_for_response,
    serialize_order,
)
from app.services.orders.lifecycle import OrderAction, assert_action


def cancel_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderCancelRequest,
    request: Request,
) -> OrderResponse:
    """取消订单：仅待签单/已派单可取消；审批通过后不允许再取消。"""
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    if not can_view_full(current) and order.sales_id != current.id:
        raise AppError("无访问权限", code=40301, status_code=403)
    assert_action(db, order, OrderAction.CANCEL)
    if order.approval_result == "approved":
        raise AppError("审批已通过，不能取消订单", code=40930, status_code=409)

    before = order_snapshot(order)
    order.stage = "cancelled"
    order.cancelled_at = datetime.now(UTC)
    order.cancel_reason = payload.reason
    order.updated_by = current.id
    order.updated_by_name = current.name

    add_event(db, order, "cancelled", "取消订单", description=payload.reason, actor=current)
    record_order_audit(
        db,
        request,
        current,
        "order.cancel",
        order,
        f"取消订单：{payload.reason}",
        before=before,
        after=order_snapshot(order),
    )
    from app.services.performance.writes import reconcile_performance

    reconcile_performance(
        db,
        reason=f"订单取消：{order.order_no or order.appointment_no}",
        current=current,
        request=request,
    )
    db.commit()
    db.refresh(order)
    return serialize_order(
        db, order, sales_view=sales_view_for_response(order, current), current=current
    )


def complete_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    request: Request,
) -> OrderResponse:
    """完结订单：必须已放款且业务确认通过。"""
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    assert_action(db, order, OrderAction.COMPLETE)
    if order.business_confirm != "confirmed":
        raise AppError("业务未确认，不能完结订单", code=40930, status_code=409)

    before = order_snapshot(order)
    order.stage = "done"
    order.completed_at = datetime.now(UTC)
    order.updated_by = current.id
    order.updated_by_name = current.name

    add_event(db, order, "completed", "订单完结", actor=current)
    record_order_audit(
        db,
        request,
        current,
        "order.complete",
        order,
        "订单完结",
        before=before,
        after=order_snapshot(order),
    )
    db.commit()
    db.refresh(order)
    return serialize_order(
        db, order, sales_view=sales_view_for_response(order, current), current=current
    )
