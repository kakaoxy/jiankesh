"""订单看板统计：与列表共用权限/scope/筛选条件，统计阶段、金额、确认与维护缺口。"""

from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import and_, case, func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import MortgageOrder, OrderAttachment, OrderTransferMaintenance
from app.schemas.order import OrderFilter, OrderOption, OrderStatsResponse
from app.services.auth import CurrentUser
from app.services.banks.common import SHANGHAI, today_shanghai
from app.services.orders.common import (
    can_access_ops_scope,
    can_view_all_orders,
    ensure_view_permission,
    is_sales_only,
)
from app.services.orders.filters import (
    CONFIRM_RESULTS,
    CONFIRM_STAGES,
    order_conditions,
    scope_conditions,
)
from app.services.orders.maintenance import GROUP_SPECS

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


def _confirm_count(db: Session, conditions: list[Any], state: str) -> int:
    return (
        db.scalar(
            select(func.count())
            .select_from(MortgageOrder)
            .where(
                *conditions,
                MortgageOrder.stage.in_(CONFIRM_STAGES),
                MortgageOrder.approval_result.in_(CONFIRM_RESULTS),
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
    conditions = order_conditions(current, filters, sales_view=sales_view)
    scope_filters = scope_conditions(current, filters, sales_view=sales_view)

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
        *scope_filters,
        MortgageOrder.created_at >= month_start,
        MortgageOrder.created_at < month_end,
    ]
    sales_month_count = (
        db.scalar(select(func.count()).select_from(MortgageOrder).where(*month_conditions)) or 0
    )
    sales_month_commercial = db.scalar(
        select(func.coalesce(func.sum(_commercial_amount_expr()), 0)).where(*month_conditions)
    )
    phase_counts, sales_total = _phase_counts(db, scope_filters)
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
