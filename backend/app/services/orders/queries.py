"""订单查询服务：列表裁剪、看板统计、详情、附件读取。Router 不直接查库。"""

from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Literal

from sqlalchemy import and_, case, false, func, or_, select
from sqlalchemy.orm import Session

from app.core.business_permissions import FOLLOW_UP_PERMISSION_KEYS
from app.core.errors import AppError
from app.models import (
    MerchantAgent,
    MortgageOrder,
    OrderAttachment,
    OrderTransferMaintenance,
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
    Phase,
)
from app.services.auth import CurrentUser
from app.services.banks.common import SHANGHAI, today_shanghai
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
from app.services.orders.maintenance import GROUP_SPECS

# 待业务确认的展示范围：审批通过或未通过后到放款后都算销售待确认窗口。
_CONFIRM_STAGES = ("approval", "disbursed")
# 待确认口径的审批结果：通过单与未通过单都需销售业务确认（033 B1）。
_CONFIRM_RESULTS = ("approved", "rejected")
# 近 30 天签单金额：仅统计已签单且仍有效的订单，金额取签单时的商贷金额（030）。
_SIGNED_STAGES = ("approval", "disbursed", "done")
_SIGNED_WINDOW_DAYS = 30
# 小程序首页阶段键（032 D24）：approval 按审批结果拆两类，另提供待放款细分。
_PHASE_KEYS = (
    "dispatch",
    "sign",
    "approval_unapproved",
    "approval_approved",
    "pending_disbursement",
    "disbursed",
    "done",
    "cancelled",
)
# 过户资料维护三组（026）：组完成 = 日期非空 + 该组至少一份放款阶段附件。
# 组定义与资料位以 `maintenance.GROUP_SPECS` 为唯一来源（C3），此处只做视图派生。
_MAINTENANCE_GROUPS: tuple[tuple[str, tuple[str, ...]], ...] = tuple(
    (spec.date_field, spec.slot_categories) for spec in GROUP_SPECS.values()
)


def _phase_conditions(phase: Phase) -> list[Any]:
    """阶段键 → SQL 条件；必须与 §4.7 阶段映射表一致。"""
    if phase == "dispatch":
        return [MortgageOrder.stage == "dispatch"]
    if phase == "sign":
        return [MortgageOrder.stage == "sign"]
    if phase == "approval_unapproved":
        return [
            MortgageOrder.stage == "approval",
            MortgageOrder.approval_result != "approved",
        ]
    if phase == "approval_approved":
        return [MortgageOrder.stage == "approval", MortgageOrder.approval_result == "approved"]
    if phase == "pending_disbursement":
        # 041：业务确认不阻塞放款（业务规范第 9 条），审批通过即可登记。
        return [
            MortgageOrder.stage == "approval",
            MortgageOrder.approval_result == "approved",
        ]
    return [MortgageOrder.stage == phase]


def _scope_conditions(current: CurrentUser, filters: OrderFilter, *, sales_view: bool) -> list[Any]:
    """数据范围与业务筛选（不含阶段/阶段键）：列表与统计共用。"""
    conditions: list[Any] = []
    if filters.keyword:
        if any(ord(char) < 32 for char in filters.keyword):
            # PostgreSQL text 不接受 NUL；控制字符也不应进入 ILIKE，统一中文 422。
            raise AppError(
                "搜索关键词格式不正确",
                code=42201,
                status_code=422,
                field_errors={"keyword": "格式不正确"},
            )
        like = f"%{filters.keyword}%"
        non_pii_keyword = or_(
            MortgageOrder.order_no.ilike(like),
            MortgageOrder.appointment_no.ilike(like),
            MortgageOrder.contact_name.ilike(like),
            MortgageOrder.agent_id.in_(
                select(MerchantAgent.id).where(MerchantAgent.name.ilike(like))
            ),
        )
        customer_name_keyword = MortgageOrder.customer_name.ilike(like)
        if sales_view:
            # 销售端客户姓名已脱敏：第二销售人只读协作单不得用关键词反查被脱敏的姓名；
            # 报单人本人仍可按客户姓名搜索自己的订单。
            conditions.append(
                or_(
                    and_(
                        MortgageOrder.sales_id == current.id,
                        or_(non_pii_keyword, customer_name_keyword),
                    ),
                    and_(
                        MortgageOrder.secondary_sales_id == current.id,
                        non_pii_keyword,
                    ),
                )
            )
        else:
            conditions.append(or_(non_pii_keyword, customer_name_keyword))
    if filters.bank_branch_id:
        # 越界 int4 的筛选值不可能命中任何订单；直接按空结果过滤，避免绑定溢出 500。
        conditions.append(
            MortgageOrder.bank_branch_id == filters.bank_branch_id
            if is_valid_db_id(filters.bank_branch_id)
            else false()
        )
    if filters.follow_up_id:
        conditions.append(
            MortgageOrder.follow_up_id == filters.follow_up_id
            if is_valid_db_id(filters.follow_up_id)
            else false()
        )
    if filters.only_assigned:
        conditions.append(MortgageOrder.follow_up_id.is_not(None))
    if filters.business_confirm:
        conditions.append(MortgageOrder.business_confirm == filters.business_confirm)
    if filters.needs_confirm:
        conditions.append(MortgageOrder.stage.in_(_CONFIRM_STAGES))
        conditions.append(MortgageOrder.approval_result.in_(_CONFIRM_RESULTS))
        conditions.append(MortgageOrder.business_confirm.in_(("pending", "rejected")))
        if sales_view:
            # “待我确认”只统计当前报单人；第二销售人只读，不能确认。
            conditions.append(MortgageOrder.sales_id == current.id)
    if sales_view:
        conditions.append(
            or_(
                MortgageOrder.sales_id == current.id,
                MortgageOrder.secondary_sales_id == current.id,
            )
        )
    elif not can_view_all_orders(current):
        # D5：非管理员跟单人只看「未分配 + 分配给本人」的订单。
        conditions.append(
            or_(MortgageOrder.follow_up_id.is_(None), MortgageOrder.follow_up_id == current.id)
        )
    return conditions


def _conditions(current: CurrentUser, filters: OrderFilter, *, sales_view: bool) -> list[Any]:
    """列表与统计共用的完整筛选条件；`scope=sales` 时强制仅本人。"""
    conditions = _scope_conditions(current, filters, sales_view=sales_view)
    stage = filters.stage or (TAB_STAGE.get(filters.tab) if filters.tab else None)
    if stage:
        conditions.append(MortgageOrder.stage == stage)
    if filters.phase:
        conditions.extend(_phase_conditions(filters.phase))
    return conditions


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
    conditions = _conditions(current, filters, sales_view=sales_view)

    total = db.scalar(select(func.count()).select_from(MortgageOrder).where(*conditions)) or 0
    offset = (filters.page - 1) * filters.page_size
    # 超大页码直接视为空页：避免 OFFSET 绑定超出 PostgreSQL BIGINT 触发 500。
    rows = (
        db.scalars(
            select(MortgageOrder)
            .where(*conditions)
            .order_by(MortgageOrder.updated_at.desc(), MortgageOrder.id.desc())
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


def _confirm_count(db: Session, conditions: list[Any], state: str) -> int:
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


def _month_bounds() -> tuple[datetime, datetime]:
    """本月起止（Asia/Shanghai），用于本月报单统计。"""
    today = today_shanghai()
    start = datetime(today.year, today.month, 1, tzinfo=SHANGHAI)
    end = (
        datetime(today.year + 1, 1, 1, tzinfo=SHANGHAI)
        if today.month == 12
        else datetime(today.year, today.month + 1, 1, tzinfo=SHANGHAI)
    )
    return start, end


def _commercial_amount_expr():
    """商贷金额：优先拆分值；历史纯商贷缺拆分时按总额回退（030）。"""
    return func.coalesce(
        MortgageOrder.commercial_loan_amount,
        case((MortgageOrder.loan_method == "商贷", MortgageOrder.loan_amount), else_=0),
    )


def _phase_counts(db: Session, scope_conditions: list[Any]) -> tuple[dict[str, int], int]:
    """按 7 个筛选键口径统计（另含 pending_disbursement 细分），供首页 chip。

    pending_disbursement = 已审批通过且尚未放款，不要求业务确认（041）。
    """
    rows = db.execute(
        select(
            MortgageOrder.stage,
            MortgageOrder.approval_result,
            func.count(),
        )
        .where(*scope_conditions)
        .group_by(
            MortgageOrder.stage,
            MortgageOrder.approval_result,
        )
    ).all()
    counts = {key: 0 for key in _PHASE_KEYS}
    total = 0
    for stage, approval_result, count in rows:
        total += count
        if stage == "approval":
            if approval_result == "approved":
                counts["approval_approved"] += count
                counts["pending_disbursement"] += count
            else:
                counts["approval_unapproved"] += count
        elif stage in counts:
            counts[stage] += count
    return counts, total


def _maintained_count_expr():
    """三组维护完成数（0–3）SQL 表达式，与 026 的快照派生规则一致。"""
    parts = []
    for date_field, categories in _MAINTENANCE_GROUPS:
        has_file = (
            select(OrderAttachment.id)
            .where(
                OrderAttachment.order_id == MortgageOrder.id,
                OrderAttachment.attachment_stage == "disbursed",
                OrderAttachment.category.in_(categories),
            )
            .exists()
        )
        parts.append(
            case(
                (and_(getattr(OrderTransferMaintenance, date_field).is_not(None), has_file), 1),
                else_=0,
            )
        )
    return parts[0] + parts[1] + parts[2]


def _missing_materials_count(db: Session, conditions: list[Any]) -> int:
    statement = (
        select(func.count())
        .select_from(MortgageOrder)
        .outerjoin(
            OrderTransferMaintenance,
            OrderTransferMaintenance.order_id == MortgageOrder.id,
        )
        .where(
            *conditions,
            MortgageOrder.stage == "disbursed",
            _maintained_count_expr() < 3,
        )
    )
    return db.scalar(statement) or 0


def order_stats(db: Session, current: CurrentUser, filters: OrderFilter) -> OrderStatsResponse:
    """看板统计：与列表共用同一权限、scope 与筛选条件。"""
    if filters.scope == "all" and not can_view_all_orders(current):
        raise AppError("无权限查看全部订单", code=40301, status_code=403)
    if filters.scope == "ops" and not can_access_ops_scope(current):
        raise AppError("无访问权限", code=40301, status_code=403)
    sales_view = filters.scope == "sales" or (filters.scope is None and is_sales_only(current))
    ensure_view_permission(current, sales_view=sales_view)
    conditions = _conditions(current, filters, sales_view=sales_view)
    scope_conditions = _scope_conditions(current, filters, sales_view=sales_view)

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
    signed_sum = db.scalar(
        select(func.coalesce(func.sum(_commercial_amount_expr()), 0)).where(*signed_conditions)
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

    month_start, month_end = _month_bounds()
    month_conditions = [
        *scope_conditions,
        MortgageOrder.created_at >= month_start,
        MortgageOrder.created_at < month_end,
    ]
    sales_month_count = (
        db.scalar(select(func.count()).select_from(MortgageOrder).where(*month_conditions)) or 0
    )
    sales_month_commercial = db.scalar(
        select(func.coalesce(func.sum(_commercial_amount_expr()), 0)).where(*month_conditions)
    )
    phase_counts, sales_total = _phase_counts(db, scope_conditions)
    missing_materials = _missing_materials_count(db, conditions)
    confirm_conditions = (
        [*conditions, MortgageOrder.sales_id == current.id] if sales_view else conditions
    )

    return OrderStatsResponse(
        total=sum(by_stage.values()),
        dispatch=by_stage.get("dispatch", 0),
        sign=by_stage.get("sign", 0),
        approval=by_stage.get("approval", 0),
        disbursed=by_stage.get("disbursed", 0),
        done=by_stage.get("done", 0),
        cancelled=by_stage.get("cancelled", 0),
        pending_confirm=_confirm_count(db, confirm_conditions, "pending")
        + _confirm_count(db, confirm_conditions, "rejected"),
        pending_confirm_only=_confirm_count(db, confirm_conditions, "pending"),
        rejected_confirm=_confirm_count(db, confirm_conditions, "rejected"),
        total_approved=Decimal(str(approved_sum or 0)),
        signed_amount_30d=Decimal(str(signed_sum or 0)),
        signed_count_30d=signed_count,
        banks=[OrderOption(id=row[0], name=row[1] or "") for row in bank_rows],
        owners=[OrderOption(id=row[0], name=row[1] or "") for row in owners_rows],
        earliest_dispatch_at=earliest_dispatch_at,
        sales_total=sales_total,
        sales_month_count=sales_month_count,
        sales_month_commercial=Decimal(str(sales_month_commercial or 0)),
        missing_materials=missing_materials,
        phase_counts=phase_counts,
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
