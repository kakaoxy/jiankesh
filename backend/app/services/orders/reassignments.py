"""改派申请与审批：已签单订单换机构/信贷员，审批通过后必须重新业务确认。"""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import FinanceOrder, OrderReassignmentRequest
from app.schemas.order import (
    OrderReassignmentCreate,
    OrderReassignmentResponse,
    OrderReassignmentReview,
    OrderResponse,
)
from app.services.auth import CurrentUser
from app.services.orders.common import (
    MSG_REASSIGNMENT_NOT_FOUND,
    add_event,
    ensure_order_writable,
    is_valid_db_id,
    order_or_404,
    order_snapshot,
    record_order_audit,
    resolve_branch_officer,
    sales_view_for_response,
    serialize_order,
)
from app.services.orders.lifecycle import (
    MSG_PENDING_REASSIGNMENT,
    OrderAction,
    assert_action,
    has_pending_reassignment,
)


def _response(request: OrderReassignmentRequest) -> OrderReassignmentResponse:
    return OrderReassignmentResponse.model_validate(request)


def request_reassignment(
    db: Session,
    current: CurrentUser,
    order_id: int,
    payload: OrderReassignmentCreate,
    request: Request,
) -> OrderReassignmentResponse:
    """提交改派申请；同一订单只允许一条待审批申请。"""
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    assert_action(db, order, OrderAction.REQUEST_REASSIGN)
    branch, bank, officer = resolve_branch_officer(
        db,
        payload.to_branch_id,
        payload.to_officer_id,
        branch_field="to_branch_id",
        officer_field="to_officer_id",
    )
    if branch.id == order.bank_branch_id and officer.id == order.officer_id:
        message = "改派目标不能与当前机构/信贷员一致"
        raise AppError(
            "改派目标与当前机构/信贷员一致",
            code=42237,
            status_code=422,
            field_errors={"to_branch_id": message, "to_officer_id": message},
        )
    if has_pending_reassignment(db, order.id):
        raise AppError(MSG_PENDING_REASSIGNMENT, code=40932, status_code=409)

    item = OrderReassignmentRequest(
        order_id=order.id,
        from_branch_id=order.bank_branch_id,
        from_branch_name=order.bank_branch_name,
        from_officer_id=order.officer_id,
        from_officer_name=order.officer_name,
        to_branch_id=branch.id,
        to_branch_name=branch.name,
        to_officer_id=officer.id,
        to_officer_name=officer.name,
        reason=payload.reason,
        status="pending",
        requested_by=current.id,
        requested_by_name=current.name,
        requested_at=datetime.now(UTC),
    )
    db.add(item)
    add_event(
        db,
        order,
        "reassignment_requested",
        "提改派申请",
        description=f"申请改派至 {bank.short_name}·{branch.name}，信贷员 {officer.name}",
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.reassign.request",
        order,
        f"提改派申请至 {bank.short_name}·{branch.name}",
        before=order_snapshot(order),
        after={**order_snapshot(order), "to_branch_id": branch.id, "to_officer_id": officer.id},
    )
    try:
        db.commit()
    except IntegrityError as exc:
        # 并发重复申请：部分唯一索引兜底，统一按“已有待审批改派”返回。
        db.rollback()
        raise AppError(MSG_PENDING_REASSIGNMENT, code=40932, status_code=409) from exc
    db.refresh(item)
    return _response(item)


def review_reassignment(
    db: Session,
    current: CurrentUser,
    order_id: int,
    reassignment_id: int,
    payload: OrderReassignmentReview,
    request: Request,
    *,
    approve: bool,
) -> OrderResponse:
    """审批改派：通过则更新机构/信贷员并重置政策快照与确认/财务锁。"""
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    if not is_valid_db_id(reassignment_id):
        raise AppError(MSG_REASSIGNMENT_NOT_FOUND, code=40422, status_code=404)
    item = db.scalar(
        select(OrderReassignmentRequest).where(
            OrderReassignmentRequest.id == reassignment_id,
            OrderReassignmentRequest.order_id == order.id,
        )
    )
    if item is None:
        raise AppError("改派申请不存在", code=40422, status_code=404)
    if item.status != "pending":
        raise AppError("改派申请已处理", code=40930, status_code=409)
    assert_action(db, order, OrderAction.REVIEW_REASSIGN)

    item.status = "approved" if approve else "rejected"
    item.review_note = payload.note
    item.reviewed_by = current.id
    item.reviewed_by_name = current.name
    item.reviewed_at = datetime.now(UTC)

    before = {
        **order_snapshot(order),
        "bank_branch_id": order.bank_branch_id,
        "officer_id": order.officer_id,
    }
    if approve:
        branch, bank, officer = resolve_branch_officer(
            db,
            item.to_branch_id,
            item.to_officer_id,
            branch_field="to_branch_id",
            officer_field="to_officer_id",
        )
        order.bank_id = bank.id
        order.bank_branch_id = branch.id
        order.bank_branch_name = branch.name
        order.bank_full_name = branch.full_name
        order.bank_short_name = bank.short_name
        order.officer_id = officer.id
        order.officer_name = officer.name
        order.officer_phone = officer.phone
        # 机构/信贷员变更后原政策快照失效，必须重新签单确认。
        order.policy_snapshot = None
        order.stage = "sign"
        order.approval_result = "pending"
        order.approval_date = None
        order.approval_bank_branch_id = None
        order.approval_bank_name = None
        order.approval_bank_short = None
        order.approval_amount = None
        order.disbursement_condition = None
        order.approval_note = None
        order.disbursement_date = None
        order.disbursement_amount = None
        order.disbursement_note = None
        order.disbursed_at = None
        order.business_confirm = "pending"
        order.business_confirm_reason = None
        order.business_confirmed_by = None
        order.business_confirmed_by_name = None
        order.business_confirmed_at = None
        finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order.id))
        if finance is not None:
            finance.status = "pending"
            finance.disbursed_at = None
            finance.archive_ready = False
            finance.commission_locked = True
        title = "改派通过"
    else:
        title = "改派驳回"

    order.updated_by = current.id
    order.updated_by_name = current.name
    add_event(db, order, "reassignment_reviewed", title, description=payload.note, actor=current)
    record_order_audit(
        db,
        request,
        current,
        "order.reassign.review",
        order,
        title,
        before=before,
        after={
            **order_snapshot(order),
            "bank_branch_id": order.bank_branch_id,
            "officer_id": order.officer_id,
        },
    )
    if approve:
        from app.services.performance.writes import reconcile_performance

        reconcile_performance(
            db,
            reason=f"改派通过导致绩效资格变化：{order.order_no or order.appointment_no}",
            current=current,
            request=request,
        )
    db.commit()
    db.refresh(order)
    return serialize_order(
        db, order, sales_view=sales_view_for_response(order, current), current=current
    )
