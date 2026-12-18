"""销售业务确认：联动财务归档与佣金锁定。"""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import FinanceOrder
from app.schemas.order import OrderBusinessConfirm, OrderResponse
from app.services.auth import CurrentUser
from app.services.orders.common import (
    add_event,
    order_or_404,
    order_snapshot,
    record_order_audit,
    resolve_agent,
    sales_view_for_response,
    serialize_order,
)
from app.services.orders.lifecycle import OrderAction, assert_action


def business_confirm_order(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderBusinessConfirm,
    request: Request,
) -> OrderResponse:
    """销售确认/驳回：审批通过单确认解锁归档与佣金；未通过单确认仍锁定；驳回保持锁定。"""
    order = order_or_404(db, order_id, for_update=True)
    if order.sales_id != current.id and "order.case.update" not in current.permissions:
        raise AppError("仅报单销售本人可进行业务确认", code=40301, status_code=403)
    assert_action(db, order, OrderAction.BUSINESS_CONFIRM)
    if order.approval_result == "pending":
        raise AppError("审批未登记，不能进行业务确认", code=40930, status_code=409)
    if payload.result == "confirmed" and order.business_confirm == "confirmed":
        raise AppError("业务确认已确认，请勿重复提交", code=40930, status_code=409)
    if payload.result == "rejected" and order.business_confirm != "pending":
        raise AppError("仅待确认订单可驳回", code=40930, status_code=409)
    if payload.result == "pending" and order.business_confirm != "rejected":
        raise AppError("仅已驳回订单可撤销驳回", code=40930, status_code=409)
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order.id))
    if finance is None:
        raise AppError("财务订单不存在，请检查签单确认", code=40930, status_code=409)

    # 028：业务确认补充/确认对接经纪人。确认时必须有效；驳回/撤销驳回不强制。
    agent_id = order.agent_id
    agent_name = order.agent_name
    if payload.agent_id is not None:
        agent = resolve_agent(db, payload.agent_id, order.store_id)
        assert agent is not None
        agent_id, agent_name = agent.id, agent.name
    elif payload.result == "confirmed":
        if agent_id is None:
            raise AppError(
                "业务确认前请补充对接经纪人",
                code=42230,
                status_code=422,
                field_errors={"agent_id": "对接经纪人必填"},
            )
        # 未重新选择也要确认现有经纪人仍启用且属于本门店，避免历史停用档案被带过。
        agent = resolve_agent(db, agent_id, order.store_id)
        assert agent is not None
        agent_name = agent.name
    agent_changed = agent_id != order.agent_id or agent_name != order.agent_name

    before = {
        **order_snapshot(order),
        "agent_id": order.agent_id,
        "agent_name": order.agent_name,
        "archive_ready": finance.archive_ready,
        "commission_locked": finance.commission_locked,
    }
    order.agent_id = agent_id
    order.agent_name = agent_name
    order.business_confirm = payload.result
    order.business_confirm_reason = payload.reason
    if payload.result == "pending":
        order.business_confirmed_by = None
        order.business_confirmed_by_name = None
        order.business_confirmed_at = None
    else:
        order.business_confirmed_by = current.id
        order.business_confirmed_by_name = current.name
        order.business_confirmed_at = datetime.now(UTC)
    if payload.result == "confirmed":
        # 033 Q1：仅审批通过单确认才解锁归档与佣金；未通过单无放款/应收，确认后仍锁定。
        approved = order.approval_result == "approved"
        finance.archive_ready = approved
        finance.commission_locked = not approved
        title = "销售确认"
    elif payload.result == "rejected":
        finance.archive_ready = False
        finance.commission_locked = True
        title = "销售驳回"
    else:
        finance.archive_ready = False
        finance.commission_locked = True
        title = "销售撤销驳回"
    order.updated_by = current.id
    order.updated_by_name = current.name

    description = payload.reason
    if agent_changed:
        agent_note = f"对接经纪人：{agent_name or '未指定'}"
        description = f"{description}；{agent_note}" if description else agent_note

    add_event(
        db,
        order,
        "business_confirm",
        title,
        description=description,
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.business_confirm",
        order,
        title,
        before=before,
        after={
            **order_snapshot(order),
            "agent_id": order.agent_id,
            "agent_name": order.agent_name,
            "archive_ready": finance.archive_ready,
            "commission_locked": finance.commission_locked,
        },
    )
    # 绩效资格随业务确认解锁/锁定变化：同一事务处理待结资格或已结回调。
    from app.services.performance.writes import reconcile_performance

    reconcile_performance(
        db,
        reason=f"业务确认：{order.order_no or order.appointment_no} {title}",
        current=current,
        request=request,
    )
    db.commit()
    db.refresh(order)
    return serialize_order(
        db, order, sales_view=sales_view_for_response(order, current), current=current
    )
