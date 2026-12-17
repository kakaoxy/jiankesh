"""订单查询服务：列表裁剪、看板统计、详情、附件读取。Router 不直接查库。

筛选条件在 `filters.py`，看板统计在 `stats.py`；此处统一再导出 `order_stats`，
`from app.services.orders.queries import ...` 的既有导入路径不变。
"""

from typing import Any, Literal

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.core.business_permissions import FOLLOW_UP_PERMISSION_KEYS
from app.core.errors import AppError
from app.models import (
    MerchantAgent,
    MortgageOrder,
    OrderAttachment,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.schemas.order import (
    OrderFilter,
    OrderListResponse,
    OrderOption,
    OrderResponse,
)
from app.services.auth import CurrentUser
from app.services.orders.common import (
    MAX_DB_BIGINT,
    MSG_ATTACHMENT_NOT_FOUND,
    can_access_ops_scope,
    can_view_all_orders,
    can_view_follow_up_phone,
    ensure_order_visible,
    ensure_view_permission,
    is_sales_only,
    is_valid_db_id,
    order_by_key,
    order_or_404,
    serialize_order,
)
from app.services.orders.filters import order_conditions
from app.services.orders.stats import order_stats

__all__ = [
    "active_sales_option",
    "get_attachment_for_download",
    "get_order_detail",
    "list_follow_up_options",
    "list_orders",
    "list_sales_options",
    "order_stats",
]

# 名册先按作业阶段推进，再按同阶段的预约签单日期、时间升序；
# 同值的 id 倒序兜底，保证分页顺序稳定。
ORDER_STAGE_PRIORITY: tuple[str, ...] = (
    "dispatch",
    "sign",
    "approval",
    "disbursed",
    "done",
    "cancelled",
)
_ORDER_STAGE_RANK = case(
    {stage: index for index, stage in enumerate(ORDER_STAGE_PRIORITY)},
    value=MortgageOrder.stage,
    else_=len(ORDER_STAGE_PRIORITY),
)


def sales_options_statement() -> Any:
    """销售候选的唯一定义：在职且具备报单权限（报单与第二销售人共用）。"""
    return (
        select(User.id, User.name)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .where(
            User.status == "active",
            RolePermission.permission_key == "order.appointment.create",
        )
        .distinct()
    )


def active_sales_option(db: Session, user_id: int) -> tuple[int, str] | None:
    """按订单候选同一口径校验单个销售人；不存在/停用/无报单权限返回 None。"""
    if not is_valid_db_id(user_id):
        return None
    row = db.execute(sales_options_statement().where(User.id == user_id)).first()
    return (row[0], row[1]) if row else None


def list_sales_options(db: Session) -> list[OrderOption]:
    """报单销售候选人：在职且具备报单权限的员工，按姓名排序。"""
    rows = db.execute(sales_options_statement().order_by(User.name, User.id)).all()
    return [OrderOption(id=user_id, name=name) for user_id, name in rows]


def list_follow_up_options(db: Session) -> list[OrderOption]:
    """派单/接待人候选：在职且具备跟单办理权限的员工，只回 id/姓名。"""
    rows = db.execute(
        select(User.id, User.name)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .where(
            User.status == "active",
            RolePermission.permission_key.in_(FOLLOW_UP_PERMISSION_KEYS),
        )
        .distinct()
        .order_by(User.name, User.id)
    ).all()
    return [OrderOption(id=user_id, name=name) for user_id, name in rows]


def list_orders(db: Session, current: CurrentUser, filters: OrderFilter) -> OrderListResponse:
    """分页列表；`scope=sales` 仅本人脱敏，`scope=ops` 按跟单数据范围校验。"""
    if filters.scope == "all" and not can_view_all_orders(current):
        raise AppError("无权限查看全部订单", code=40301, status_code=403)
    if filters.scope == "ops" and not can_access_ops_scope(current):
        raise AppError("无访问权限", code=40301, status_code=403)
    # 显式 ops 必须走跟单视图；只有 scope=sales 或未指定 scope 的纯销售才脱敏收窄。
    sales_view = filters.scope == "sales" or (filters.scope is None and is_sales_only(current))
    ensure_view_permission(current, sales_view=sales_view)
    conditions = order_conditions(current, filters, sales_view=sales_view)

    total = db.scalar(select(func.count()).select_from(MortgageOrder).where(*conditions)) or 0
    offset = (filters.page - 1) * filters.page_size
    # 超大页码直接视为空页：避免 OFFSET 绑定超出 PostgreSQL BIGINT 触发 500。
    rows = (
        db.scalars(
            select(MortgageOrder)
            .where(*conditions)
            .order_by(
                _ORDER_STAGE_RANK,
                MortgageOrder.appointment_date.asc(),
                MortgageOrder.appointment_time.asc().nulls_last(),
                MortgageOrder.id.desc(),
            )
            .offset(offset)
            .limit(filters.page_size)
        ).all()
        if offset <= MAX_DB_BIGINT
        else []
    )
    agent_ids = {row.agent_id for row in rows if row.agent_id is not None}
    agents = (
        {
            agent.id: agent
            for agent in db.scalars(select(MerchantAgent).where(MerchantAgent.id.in_(agent_ids)))
        }
        if agent_ids
        else {}
    )
    follow_up_ids = {
        row.follow_up_id
        for row in rows
        if row.follow_up_id is not None and can_view_follow_up_phone(row, current)
    }
    follow_up_phones = (
        {user.id: user.phone for user in db.scalars(select(User).where(User.id.in_(follow_up_ids)))}
        if follow_up_ids
        else {}
    )
    return OrderListResponse(
        items=[
            serialize_order(
                db,
                row,
                sales_view=sales_view,
                agents=agents,
                current=current,
                follow_up_phones=follow_up_phones,
            )
            for row in rows
        ],
        total=total,
        page=filters.page,
        page_size=filters.page_size,
    )


def get_order_detail(
    db: Session,
    current: CurrentUser,
    key: str,
    scope: Literal["sales", "ops"] | None = None,
) -> OrderResponse:
    """详情：按显式 `scope` 校验报单/跟单数据范围；缺省沿用既有可见性口径。"""
    order = order_by_key(db, key)
    sales_view = ensure_order_visible(order, current, scope=scope)
    return serialize_order(db, order, with_relations=True, sales_view=sales_view, current=current)


def get_attachment_for_download(
    db: Session, current: CurrentUser, order_id: int, attachment_id: int
) -> tuple[OrderAttachment, bool]:
    """校验订单可见性并返回附件与是否销售裁剪视图。"""
    order = order_or_404(db, order_id)
    sales_view = ensure_order_visible(order, current)
    if not is_valid_db_id(attachment_id):
        raise AppError(MSG_ATTACHMENT_NOT_FOUND, code=40421, status_code=404)
    attachment = db.scalar(
        select(OrderAttachment).where(
            OrderAttachment.id == attachment_id, OrderAttachment.order_id == order.id
        )
    )
    if attachment is None:
        raise AppError(MSG_ATTACHMENT_NOT_FOUND, code=40421, status_code=404)
    return attachment, sales_view
