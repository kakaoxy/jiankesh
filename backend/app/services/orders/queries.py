"""订单查询服务：列表裁剪、看板统计、详情、附件读取。Router 不直接查库。"""

from datetime import timedelta
from decimal import Decimal

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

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
    TAB_STAGE,
    OrderFilter,
    OrderListResponse,
    OrderOption,
    OrderResponse,
    OrderStatsResponse,
)
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.orders.common import (
    MSG_ATTACHMENT_NOT_FOUND,
    ensure_order_visible,
    ensure_view_permission,
    is_sales_only,
    order_by_key,
    order_or_404,
    serialize_order,
)

# 待业务确认的展示范围：审批通过或未通过后到放款后都算销售待确认窗口。
_CONFIRM_STAGES = ("approval", "disbursed")
# 待确认口径的审批结果：通过单与未通过单都需销售业务确认（033 B1）。
_CONFIRM_RESULTS = ("approved", "rejected")
# 近 30 天签单金额：仅统计已签单且仍有效的订单，金额取签单时的商贷金额（030）。
_SIGNED_STAGES = ("approval", "disbursed", "done")
_SIGNED_WINDOW_DAYS = 30


def _conditions(current: CurrentUser, filters: OrderFilter, *, sales_view: bool) -> list:
    """列表与统计共用的筛选条件；`scope=sales` 时强制仅本人。"""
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
                MortgageOrder.agent_id.in_(
                    select(MerchantAgent.id).where(MerchantAgent.name.ilike(like))
                ),
            )
        )
    if filters.bank_branch_id:
        conditions.append(MortgageOrder.bank_branch_id == filters.bank_branch_id)
    if filters.follow_up_id:
        conditions.append(MortgageOrder.follow_up_id == filters.follow_up_id)
    if filters.only_assigned:
        conditions.append(MortgageOrder.follow_up_id.is_not(None))
    if filters.business_confirm:
        conditions.append(MortgageOrder.business_confirm == filters.business_confirm)
    if filters.needs_confirm:
        conditions.append(MortgageOrder.stage.in_(_CONFIRM_STAGES))
        conditions.append(MortgageOrder.approval_result.in_(_CONFIRM_RESULTS))
        conditions.append(MortgageOrder.business_confirm.in_(("pending", "rejected")))
    if sales_view:
        conditions.append(MortgageOrder.sales_id == current.id)
    return conditions


def list_sales_options(db: Session) -> list[OrderOption]:
    """报单销售人候选：在职且具备报单权限的员工，按姓名排序。"""
    rows = db.execute(
        select(User.id, User.name)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .where(
            User.status == "active",
            RolePermission.permission_key == "order.appointment.create",
        )
        .distinct()
        .order_by(User.name, User.id)
    ).all()
    return [OrderOption(id=user_id, name=name) for user_id, name in rows]


def list_orders(db: Session, current: CurrentUser, filters: OrderFilter) -> OrderListResponse:
    """分页列表；`scope=sales` 强制仅本人并裁剪机构全称/信贷员电话。"""
    if is_sales_only(current) and filters.scope == "all":
        raise AppError("无权限查看全部订单", code=40301, status_code=403)
    sales_view = filters.scope == "sales" or is_sales_only(current)
    ensure_view_permission(current, sales_view=sales_view)
    conditions = _conditions(current, filters, sales_view=sales_view)

    total = db.scalar(select(func.count()).select_from(MortgageOrder).where(*conditions)) or 0
    rows = db.scalars(
        select(MortgageOrder)
        .where(*conditions)
        .order_by(MortgageOrder.updated_at.desc(), MortgageOrder.id.desc())
        .offset((filters.page - 1) * filters.page_size)
        .limit(filters.page_size)
    ).all()
    agent_ids = {row.agent_id for row in rows if row.agent_id is not None}
    agents = (
        {
            agent.id: agent
            for agent in db.scalars(select(MerchantAgent).where(MerchantAgent.id.in_(agent_ids)))
        }
        if agent_ids
        else {}
    )
    return OrderListResponse(
        items=[serialize_order(db, row, sales_view=sales_view, agents=agents) for row in rows],
        total=total,
        page=filters.page,
        page_size=filters.page_size,
    )


def _confirm_count(db: Session, conditions: list, state: str) -> int:
    return (
        db.scalar(
            select(func.count())
            .select_from(MortgageOrder)
            .where(
                *conditions,
                MortgageOrder.stage.in_(_CONFIRM_STAGES),
                MortgageOrder.approval_result.in_(_CONFIRM_RESULTS),
                MortgageOrder.business_confirm == state,
            )
        )
        or 0
    )


def order_stats(db: Session, current: CurrentUser, filters: OrderFilter) -> OrderStatsResponse:
    """看板统计：与列表共用同一权限、scope 与筛选条件。"""
    if is_sales_only(current) and filters.scope == "all":
        raise AppError("无权限查看全部订单", code=40301, status_code=403)
    sales_view = filters.scope == "sales" or is_sales_only(current)
    ensure_view_permission(current, sales_view=sales_view)
    conditions = _conditions(current, filters, sales_view=sales_view)

    stage_rows = db.execute(
        select(MortgageOrder.stage, func.count()).where(*conditions).group_by(MortgageOrder.stage)
    ).all()
    by_stage = {stage: count for stage, count in stage_rows}

    approved_sum = db.scalar(
        select(func.coalesce(func.sum(MortgageOrder.approval_amount), 0)).where(
            *conditions, MortgageOrder.approval_result == "approved"
        )
    )

    signed_conditions = [
        *conditions,
        MortgageOrder.stage.in_(_SIGNED_STAGES),
        MortgageOrder.sign_date.is_not(None),
        MortgageOrder.sign_date >= today_shanghai() - timedelta(days=_SIGNED_WINDOW_DAYS - 1),
    ]
    # 030：近 30 天签单金额按商贷金额合计；历史纯商贷缺拆分时按总额回退，
    # 组合贷/纯公积金缺拆分不计，避免把总额或公积金算成商贷。
    signed_commercial = func.coalesce(
        MortgageOrder.commercial_loan_amount,
        case((MortgageOrder.loan_method == "商贷", MortgageOrder.loan_amount), else_=0),
    )
    signed_sum = db.scalar(
        select(func.coalesce(func.sum(signed_commercial), 0)).where(*signed_conditions)
    )
    signed_count = (
        db.scalar(select(func.count()).select_from(MortgageOrder).where(*signed_conditions)) or 0
    )

    bank_rows = db.execute(
        select(MortgageOrder.bank_branch_id, func.max(MortgageOrder.bank_branch_name))
        .where(*conditions, MortgageOrder.bank_branch_id.is_not(None))
        .group_by(MortgageOrder.bank_branch_id)
        .order_by(func.max(MortgageOrder.bank_branch_name))
    ).all()
    owners_rows = db.execute(
        select(MortgageOrder.follow_up_id, func.max(MortgageOrder.follow_up_name))
        .where(*conditions, MortgageOrder.follow_up_id.is_not(None))
        .group_by(MortgageOrder.follow_up_id)
        .order_by(func.max(MortgageOrder.follow_up_name))
    ).all()

    earliest = db.execute(
        select(MortgageOrder.appointment_date, MortgageOrder.appointment_time)
        .where(
            *conditions,
            MortgageOrder.stage == "dispatch",
            MortgageOrder.appointment_date.is_not(None),
        )
        .order_by(MortgageOrder.appointment_date, MortgageOrder.appointment_time)
        .limit(1)
    ).first()
    earliest_dispatch_at = None
    if earliest is not None:
        day, clock = earliest
        earliest_dispatch_at = f"{day:%Y-%m-%d} {clock:%H:%M}" if clock else f"{day:%Y-%m-%d} 00:00"

    return OrderStatsResponse(
        total=sum(by_stage.values()),
        dispatch=by_stage.get("dispatch", 0),
        sign=by_stage.get("sign", 0),
        approval=by_stage.get("approval", 0),
        disbursed=by_stage.get("disbursed", 0),
        done=by_stage.get("done", 0),
        cancelled=by_stage.get("cancelled", 0),
        pending_confirm=_confirm_count(db, conditions, "pending")
        + _confirm_count(db, conditions, "rejected"),
        pending_confirm_only=_confirm_count(db, conditions, "pending"),
        rejected_confirm=_confirm_count(db, conditions, "rejected"),
        total_approved=Decimal(str(approved_sum or 0)),
        signed_amount_30d=Decimal(str(signed_sum or 0)),
        signed_count_30d=signed_count,
        banks=[OrderOption(id=row[0], name=row[1] or "") for row in bank_rows],
        owners=[OrderOption(id=row[0], name=row[1] or "") for row in owners_rows],
        earliest_dispatch_at=earliest_dispatch_at,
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
