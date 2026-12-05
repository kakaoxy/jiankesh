"""订单查询服务：列表裁剪、详情、附件读取。Router 不直接查库。"""

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import MortgageOrder, OrderAttachment
from app.schemas.order import TAB_STAGE, OrderFilter, OrderListResponse, OrderResponse
from app.services.auth import CurrentUser
from app.services.orders.common import (
    MSG_ATTACHMENT_NOT_FOUND,
    ensure_order_visible,
    ensure_view_permission,
    order_by_key,
    order_or_404,
    serialize_order,
)


def list_orders(db: Session, current: CurrentUser, filters: OrderFilter) -> OrderListResponse:
    """分页列表；`scope=sales` 强制仅本人并裁剪机构全称/信贷员电话/成本。"""
    sales_view = filters.scope == "sales"
    ensure_view_permission(current, sales_view=sales_view)

    conditions = []
    stage = filters.stage or (TAB_STAGE.get(filters.tab) if filters.tab else None)
    if stage:
        conditions.append(MortgageOrder.stage == stage)
    if filters.keyword:
        like = f"%{filters.keyword}%"
        conditions.append(
            or_(
                MortgageOrder.order_no.ilike(like),
                MortgageOrder.appointment_no.ilike(like),
                MortgageOrder.customer_name.ilike(like),
                MortgageOrder.contact_name.ilike(like),
            )
        )
    if filters.bank_branch_id:
        conditions.append(MortgageOrder.bank_branch_id == filters.bank_branch_id)
    if filters.follow_up_id:
        conditions.append(MortgageOrder.follow_up_id == filters.follow_up_id)
    if filters.only_assigned:
        conditions.append(MortgageOrder.follow_up_id.is_not(None))
    if sales_view:
        conditions.append(MortgageOrder.sales_id == current.id)

    total = db.scalar(select(func.count()).select_from(MortgageOrder).where(*conditions)) or 0
    rows = db.scalars(
        select(MortgageOrder)
        .where(*conditions)
        .order_by(MortgageOrder.updated_at.desc(), MortgageOrder.id.desc())
        .offset((filters.page - 1) * filters.page_size)
        .limit(filters.page_size)
    ).all()
    return OrderListResponse(
        items=[serialize_order(db, row, sales_view=sales_view) for row in rows],
        total=total,
        page=filters.page,
        page_size=filters.page_size,
    )


def get_order_detail(db: Session, current: CurrentUser, key: str) -> OrderResponse:
    """详情：有订单查看权限看全量；销售仅有报单查看权限时只能看本人并裁剪。"""
    order = order_by_key(db, key)
    sales_view = ensure_order_visible(order, current)
    return serialize_order(db, order, with_relations=True, sales_view=sales_view)


def get_attachment_for_download(
    db: Session, current: CurrentUser, order_id: int, attachment_id: int
) -> tuple[OrderAttachment, bool]:
    """校验订单可见性并返回附件与是否销售裁剪视图。"""
    order = order_or_404(db, order_id)
    sales_view = ensure_order_visible(order, current)
    attachment = db.scalar(
        select(OrderAttachment).where(
            OrderAttachment.id == attachment_id, OrderAttachment.order_id == order.id
        )
    )
    if attachment is None:
        raise AppError(MSG_ATTACHMENT_NOT_FOUND, code=40421, status_code=404)
    return attachment, sales_view
