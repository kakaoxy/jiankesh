"""按揭订单响应序列化：销售脱敏、跟单人电话/经纪人档案回填、附件与关联数据装配。

`app.services.orders.common` 统一再导出这些 helper，既有导入路径不变。
"""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import mask_id_card, mask_name, mask_phone
from app.models import (
    MerchantAgent,
    MortgageOrder,
    OrderAttachment,
    OrderEvent,
    OrderReassignmentRequest,
    User,
)
from app.schemas.order import (
    AttachmentResponse,
    OrderEventResponse,
    OrderReassignmentResponse,
    OrderResponse,
    OrderSalesAllocationResponse,
)
from app.services.auth import CurrentUser
from app.services.orders.access import can_view_follow_up_phone


def serialize_order(
    db: Session,
    order: MortgageOrder,
    *,
    with_relations: bool = False,
    sales_view: bool = False,
    agents: dict[int, MerchantAgent] | None = None,
    current: CurrentUser | None = None,
    follow_up_phones: dict[int, str] | None = None,
) -> OrderResponse:
    response = OrderResponse.model_validate(order).model_copy(
        update={"sales_allocations": build_sales_allocations(order)}
    )
    if sales_view:
        # D16：销售视角不下发机构全称；D21：保留信贷员电话供前端脱敏展示与直拨。
        # 032 §4.5：客户姓名/电话/证件号仅以脱敏值下发销售端，前端原样展示、不做二次截断。
        # Base 业务规范第 2/21 条：公司端三项积分比例不下发销售端，仅保留员工端口径。
        snapshot = response.policy_snapshot
        if isinstance(snapshot, dict):
            snapshot = {
                key: value for key, value in snapshot.items() if not key.startswith("company_")
            }
            tier = snapshot.get("matched_tier")
            if isinstance(tier, dict):
                snapshot["matched_tier"] = {
                    key: value for key, value in tier.items() if not key.startswith("company_")
                }
        response = response.model_copy(
            update={
                "bank_full_name": None,
                "approval_bank_name": None,
                "intention_bank_name": None,
                "policy_snapshot": snapshot,
                "customer_name": mask_name(response.customer_name)
                if response.customer_name
                else None,
                "customer_phone": mask_phone(response.customer_phone)
                if response.customer_phone
                else None,
                "customer_id_card": (
                    mask_id_card(response.customer_id_card) if response.customer_id_card else None
                ),
            }
        )
    if can_view_follow_up_phone(order, current):
        assert order.follow_up_id is not None
        phone = (
            follow_up_phones.get(order.follow_up_id)
            if follow_up_phones is not None
            else getattr(db.get(User, order.follow_up_id), "phone", None)
        )
        response = response.model_copy(update={"follow_up_phone": phone})
    # 对接人姓名/电话不落订单快照，读时以经纪人档案为准，档案更新后订单自动跟随。
    if order.agent_id is not None:
        agent = (
            agents.get(order.agent_id)
            if agents is not None
            else db.get(MerchantAgent, order.agent_id)
        )
        if agent is not None:
            phone = agent.phone
            if sales_view and phone:
                phone = mask_phone(phone)
            response = response.model_copy(
                update={
                    "agent_name": agent.name,
                    "contact_name": agent.name,
                    "contact_phone": phone,
                }
            )
    if not with_relations:
        return response

    events = db.scalars(
        select(OrderEvent)
        .where(OrderEvent.order_id == order.id)
        .order_by(OrderEvent.created_at, OrderEvent.id)
    ).all()
    attachments = db.scalars(
        select(OrderAttachment)
        .where(OrderAttachment.order_id == order.id)
        .order_by(OrderAttachment.uploaded_at.desc(), OrderAttachment.id.desc())
    ).all()
    reassignments = db.scalars(
        select(OrderReassignmentRequest)
        .where(OrderReassignmentRequest.order_id == order.id)
        .order_by(OrderReassignmentRequest.requested_at, OrderReassignmentRequest.id)
    ).all()
    # 局部导入避免 common ↔ maintenance 循环依赖。
    from app.services.orders.maintenance import get_or_serialize_maintenance

    return response.model_copy(
        update={
            "events": [OrderEventResponse.model_validate(item) for item in events],
            "attachments": [serialize_attachment(item) for item in attachments],
            "reassignments": [
                OrderReassignmentResponse.model_validate(item) for item in reassignments
            ],
            # 026：与上面同一批附件构造，不再额外查询。
            "transfer_maintenance": get_or_serialize_maintenance(
                db, order, attachments=attachments
            ),
        }
    )


def build_sales_allocations(order: MortgageOrder) -> list[OrderSalesAllocationResponse]:
    """订单上唯一的分配读取模型：报单人取剩余，第二销售人取录入比例。"""
    if order.sales_id is None:
        return []
    second_percent = order.secondary_sales_contribution_percent
    primary_percent = Decimal("100.00") - (second_percent or Decimal("0"))
    items = [
        OrderSalesAllocationResponse(
            sales_id=order.sales_id,
            sales_name=order.sales_name or "",
            role="primary",
            contribution_percent=primary_percent.quantize(Decimal("0.01")),
        )
    ]
    if second_percent is not None and order.secondary_sales_id is not None:
        items.append(
            OrderSalesAllocationResponse(
                sales_id=order.secondary_sales_id,
                sales_name=order.secondary_sales_name or "",
                role="secondary",
                contribution_percent=second_percent.quantize(Decimal("0.01")),
            )
        )
    return items


def serialize_attachment(attachment: OrderAttachment) -> AttachmentResponse:
    response = AttachmentResponse.model_validate(attachment)
    return response.model_copy(
        update={
            "download_url": (f"/api/v1/orders/{attachment.order_id}/attachments/{attachment.id}")
        }
    )
