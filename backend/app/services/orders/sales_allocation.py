"""销售人分配：财务在已签单的按揭订单上维护第二销售人及贡献比例。

报单人取剩余比例，第二销售人取录入比例；只读取模型由 `build_sales_allocations`
统一生成，不在此处或前端重复计算。锁定时间由后续绩效月度锁定写入。
"""

from decimal import Decimal
from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import MortgageOrder, PerformanceOrderLock
from app.schemas.order import OrderResponse, OrderSalesAllocationUpdate
from app.services.auth import CurrentUser
from app.services.orders.common import (
    order_or_404,
    record_order_audit,
    sales_view_for_response,
    serialize_order,
)
from app.services.orders.queries import active_sales_option

MSG_ALLOCATION_LOCKED = "销售人分配已随绩效锁定，不能修改"
MSG_NOT_SIGNED = "仅签单确认后的有效订单可维护销售人分配"
MSG_PRIMARY_MISSING = "订单缺少报单人，不能维护销售人分配"


def _audit_value(order: MortgageOrder) -> dict[str, Any]:
    return {
        "secondary_sales_id": order.secondary_sales_id,
        "secondary_sales_name": order.secondary_sales_name,
        "secondary_sales_contribution_percent": (
            f"{order.secondary_sales_contribution_percent:.2f}"
            if order.secondary_sales_contribution_percent is not None
            else None
        ),
    }


def _summary(primary_name: str, secondary_name: str, percent: Decimal | None) -> str:
    if percent is None:
        return f"销售人分配：仅报单人{primary_name} 100.00%"
    primary_percent = Decimal("100.00") - percent
    return (
        f"销售人分配：报单人{primary_name} {primary_percent:.2f}%，"
        f"第二销售人{secondary_name} {percent:.2f}%"
    )


def update_sales_allocation(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderSalesAllocationUpdate,
    request: Request,
) -> OrderResponse:
    """完整目标状态保存：两人同时存在或同时为空；锁定后修改与清除全部拒绝。"""
    # 与后续绩效月度锁定串行化：锁定检查与写入必须持有同一订单行锁。
    order = order_or_404(db, order_id, for_update=True)
    # 响应脱敏口径与详情可见性一致：无可读全量权限者只返回销售脱敏视图。
    sales_view = sales_view_for_response(order, current)
    if (
        order.sales_contribution_locked_at is not None
        or db.get(PerformanceOrderLock, order.id) is not None
    ):
        raise AppError(MSG_ALLOCATION_LOCKED, code=40930, status_code=409)
    if order.order_no is None or order.stage == "cancelled":
        raise AppError(MSG_NOT_SIGNED, code=40930, status_code=409)
    if order.sales_id is None:
        raise AppError(MSG_PRIMARY_MISSING, code=40930, status_code=409)

    second_id = payload.secondary_sales_id
    second_name: str | None = None
    if second_id is not None:
        if second_id == order.sales_id:
            message = "第二销售人不能是报单人"
            raise AppError(
                message,
                code=42234,
                status_code=422,
                field_errors={"secondary_sales_id": message},
            )
        if second_id == order.secondary_sales_id:
            # 已分配员工后来停用/失去权限时仍可维护比例或清除，不阻断历史纠错。
            second_name = order.secondary_sales_name
        else:
            candidate = active_sales_option(db, second_id)
            if candidate is None:
                message = "第二销售人不存在、已停用或无报单权限"
                raise AppError(
                    message,
                    code=42234,
                    status_code=422,
                    field_errors={"secondary_sales_id": message},
                )
            second_name = candidate[1]

    before = _audit_value(order)
    unchanged = (
        order.secondary_sales_id == second_id
        and order.secondary_sales_contribution_percent == payload.contribution_percent
    )
    if unchanged:
        return serialize_order(db, order, sales_view=sales_view, current=current)

    order.secondary_sales_id = second_id
    order.secondary_sales_name = second_name
    order.secondary_sales_contribution_percent = payload.contribution_percent
    order.updated_by = current.id
    order.updated_by_name = current.name
    after = _audit_value(order)
    summary = _summary(
        order.sales_name or "",
        second_name or "",
        payload.contribution_percent,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.sales_allocation.update",
        order,
        summary,
        before=before,
        after=after,
    )
    from app.services.performance.writes import reconcile_performance

    reconcile_performance(
        db,
        reason=f"销售人分配变更：{order.order_no or order.appointment_no}",
        current=current,
        request=request,
    )
    db.commit()
    db.refresh(order)
    return serialize_order(db, order, sales_view=sales_view, current=current)
