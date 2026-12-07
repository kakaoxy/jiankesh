"""按揭订单路由：只做参数/权限/响应转换，业务编排全部在 services.orders。

权限口径见需求文档 §12.4：查看/报单/派单/办理分别复用现有权限键，
销售 scope 的裁剪由服务层完成，路由不查库。
"""

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_permission
from app.core.db import get_db
from app.core.errors import AppError
from app.schemas.order import (
    AttachmentCategory,
    AttachmentResponse,
    OrderApproval,
    OrderBusinessConfirm,
    OrderCancelRequest,
    OrderCreate,
    OrderDisbursement,
    OrderDispatch,
    OrderFilter,
    OrderListResponse,
    OrderNumberPreview,
    OrderOption,
    OrderReassignmentCreate,
    OrderReassignmentResponse,
    OrderReassignmentReview,
    OrderResponse,
    OrderSignConfirm,
    OrderStatsResponse,
)
from app.services import orders as order_service

router = APIRouter(prefix="/orders", tags=["orders"])

DbDep = Annotated[Session, Depends(get_db)]

CREATE = [Depends(require_permission("order.appointment.create"))]
DISPATCH = [Depends(require_permission("order.dispatch.update"))]
CASE_UPDATE = [Depends(require_permission("order.case.update"))]
APPOINTMENT_UPDATE = [Depends(require_permission("order.appointment.update"))]


def _attachment_response(attachment) -> AttachmentResponse:
    return AttachmentResponse.model_validate(attachment).model_copy(
        update={
            "download_url": (f"/api/v1/orders/{attachment.order_id}/attachments/{attachment.id}")
        }
    )


@router.get("", response_model=OrderListResponse)
def list_orders(
    db: DbDep,
    current: CurrentUserDep,
    stage: Literal["dispatch", "sign", "approval", "disbursed", "done", "cancelled"] | None = None,
    tab: Literal["pending", "signed", "approval", "disbursed"] | None = None,
    keyword: Annotated[str | None, Query(max_length=64)] = None,
    bank_branch_id: Annotated[int | None, Query(ge=1)] = None,
    follow_up_id: Annotated[int | None, Query(ge=1)] = None,
    only_assigned: bool = False,
    business_confirm: Literal["pending", "confirmed", "rejected"] | None = None,
    needs_confirm: bool = False,
    scope: Literal["all", "sales"] | None = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
) -> OrderListResponse:
    filters = OrderFilter(
        stage=stage,
        tab=tab,
        keyword=keyword,
        bank_branch_id=bank_branch_id,
        follow_up_id=follow_up_id,
        only_assigned=only_assigned,
        business_confirm=business_confirm,
        needs_confirm=needs_confirm,
        scope=scope,
        page=page,
        page_size=page_size,
    )
    return order_service.list_orders(db, current, filters)


@router.get("/sales-options", response_model=list[OrderOption], dependencies=CREATE)
def list_sales_options(db: DbDep) -> list[OrderOption]:
    """报单销售人候选；必须注册在 `/{key}` 之前。"""
    return order_service.list_sales_options(db)


@router.get("/stats", response_model=OrderStatsResponse)
def order_stats(
    db: DbDep,
    current: CurrentUserDep,
    stage: Literal["dispatch", "sign", "approval", "disbursed", "done", "cancelled"] | None = None,
    tab: Literal["pending", "signed", "approval", "disbursed"] | None = None,
    keyword: Annotated[str | None, Query(max_length=64)] = None,
    bank_branch_id: Annotated[int | None, Query(ge=1)] = None,
    follow_up_id: Annotated[int | None, Query(ge=1)] = None,
    only_assigned: bool = False,
    business_confirm: Literal["pending", "confirmed", "rejected"] | None = None,
    needs_confirm: bool = False,
    scope: Literal["all", "sales"] | None = None,
) -> OrderStatsResponse:
    """看板统计；必须注册在 `/{key}` 之前，否则会被详情路由吞掉。"""
    filters = OrderFilter(
        stage=stage,
        tab=tab,
        keyword=keyword,
        bank_branch_id=bank_branch_id,
        follow_up_id=follow_up_id,
        only_assigned=only_assigned,
        business_confirm=business_confirm,
        needs_confirm=needs_confirm,
        scope=scope,
    )
    return order_service.order_stats(db, current, filters)


@router.get("/next-number", response_model=OrderNumberPreview, dependencies=CASE_UPDATE)
def preview_next_number(
    db: DbDep,
    sign_date: Annotated[date, Query()],
) -> OrderNumberPreview:
    """签单确认编号建议值；必须注册在 `/{key}` 之前。"""
    return OrderNumberPreview(order_no=order_service.peek_order_no(db, sign_date))


@router.get("/{key}", response_model=OrderResponse)
def get_order(db: DbDep, current: CurrentUserDep, key: str) -> OrderResponse:
    return order_service.get_order_detail(db, current, key)


@router.post(
    "",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=CREATE,
)
def create_order(
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderCreate,
) -> OrderResponse:
    return order_service.create_order(db, current, payload, request)


@router.patch("/{order_id}/dispatch", response_model=OrderResponse, dependencies=DISPATCH)
def dispatch_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderDispatch,
) -> OrderResponse:
    return order_service.dispatch_order(db, current, order_id, payload, request)


@router.post("/{order_id}/sign-confirm", response_model=OrderResponse, dependencies=CASE_UPDATE)
def sign_confirm_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderSignConfirm,
) -> OrderResponse:
    return order_service.sign_confirm_order(db, current, order_id, payload, request)


@router.post("/{order_id}/approval", response_model=OrderResponse, dependencies=CASE_UPDATE)
def register_approval(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderApproval,
) -> OrderResponse:
    return order_service.register_approval(db, current, order_id, payload, request)


@router.post(
    "/{order_id}/business-confirm",
    response_model=OrderResponse,
    dependencies=APPOINTMENT_UPDATE,
)
def business_confirm_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderBusinessConfirm,
) -> OrderResponse:
    return order_service.business_confirm_order(db, current, order_id, payload, request)


@router.post("/{order_id}/disbursement", response_model=OrderResponse, dependencies=CASE_UPDATE)
def register_disbursement(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderDisbursement,
) -> OrderResponse:
    return order_service.register_disbursement(db, current, order_id, payload, request)


@router.post("/{order_id}/cancel", response_model=OrderResponse, dependencies=APPOINTMENT_UPDATE)
def cancel_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderCancelRequest,
) -> OrderResponse:
    return order_service.cancel_order(db, current, order_id, payload, request)


@router.post("/{order_id}/complete", response_model=OrderResponse, dependencies=CASE_UPDATE)
def complete_order(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> OrderResponse:
    return order_service.complete_order(db, current, order_id, request)


@router.post(
    "/{order_id}/reassignments",
    response_model=OrderReassignmentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=CASE_UPDATE,
)
def request_reassignment(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderReassignmentCreate,
) -> OrderReassignmentResponse:
    return order_service.request_reassignment(db, current, order_id, payload, request)


@router.post(
    "/{order_id}/reassignments/{reassignment_id}/approve",
    response_model=OrderResponse,
    dependencies=DISPATCH,
)
def approve_reassignment(
    order_id: int,
    reassignment_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderReassignmentReview,
) -> OrderResponse:
    return order_service.review_reassignment(
        db, current, order_id, reassignment_id, payload, request, approve=True
    )


@router.post(
    "/{order_id}/reassignments/{reassignment_id}/reject",
    response_model=OrderResponse,
    dependencies=DISPATCH,
)
def reject_reassignment(
    order_id: int,
    reassignment_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    payload: OrderReassignmentReview,
) -> OrderResponse:
    return order_service.review_reassignment(
        db, current, order_id, reassignment_id, payload, request, approve=False
    )


@router.post(
    "/{order_id}/attachments",
    response_model=AttachmentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=CASE_UPDATE,
)
def upload_attachment(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    file: Annotated[UploadFile, File()],
    category: Annotated[AttachmentCategory, Form()] = "other",
) -> AttachmentResponse:
    attachment = order_service.create_attachment(db, current, order_id, file, category, request)
    return _attachment_response(attachment)


@router.get("/{order_id}/attachments/{attachment_id}")
def download_attachment(
    order_id: int,
    attachment_id: int,
    current: CurrentUserDep,
    db: DbDep,
) -> FileResponse:
    attachment, _ = order_service.get_attachment_for_download(db, current, order_id, attachment_id)
    path = order_service.attachment_path(attachment)
    if not path.is_file():
        raise AppError("附件文件已丢失", code=40421, status_code=404)
    return FileResponse(
        path,
        media_type=attachment.content_type,
        filename=attachment.original_name,
    )


@router.delete(
    "/{order_id}/attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=CASE_UPDATE,
)
def delete_attachment(
    order_id: int,
    attachment_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> None:
    order_service.remove_attachment(db, current, order_id, attachment_id, request)
