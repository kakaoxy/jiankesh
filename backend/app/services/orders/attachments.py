"""订单附件：校验扩展名/大小/文件头，写入数据库并调用存储层落盘/上云。

存储位置由 ``attachment_storage`` 决定（开发本地磁盘、生产 OSS），
本模块只做业务校验、元数据与审计，不直接拼文件路径。
"""

import re
from datetime import UTC, datetime
from pathlib import Path

from fastapi import Request, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.attachments import (
    ATTACHMENT_STAGE_LABELS,
    ATTACHMENT_STAGE_ORDER,
    attachment_slot_error,
)
from app.core.config import settings
from app.core.errors import AppError
from app.models import MortgageOrder, OrderAttachment
from app.schemas.order import AttachmentStageSummary, AttachmentSummaryResponse
from app.services.auth import CurrentUser
from app.services.orders import attachment_storage
from app.services.orders.attachment_storage import OpenedObject
from app.services.orders.common import (
    MSG_ATTACHMENT_NOT_FOUND,
    STAGE_DISBURSED,
    add_event,
    ensure_order_visible,
    ensure_order_writable,
    ensure_transfer_write_permission,
    is_valid_db_id,
    order_or_404,
    order_snapshot,
    record_order_audit,
)
from app.services.orders.lifecycle import OrderAction, assert_action

# 026：过户资料维护的五类资料位各只允许一份；同分类重复上传按 409/42246 拒绝。
_SINGLE_SLOT_CATEGORIES = frozenset(
    {
        "receipt",
        "new_property",
        "property_survey",
        "mortgage_certificate",
        "release_property_survey",
    }
)
MSG_SLOT_OCCUPIED = "该资料位已有文件，请先移除后再上传"
# 026：放款阶段只放开本阶段资料的移除，报单/签单/审批资料在放款后仍按原口径锁定。
MSG_DISBURSED_DELETE_LIMIT = "已放款订单只能移除放款阶段资料"

ALLOWED_TYPES: dict[str, str] = {
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "pdf": "application/pdf",
}
_MAGIC = {
    "image/jpeg": lambda data: data.startswith(b"\xff\xd8\xff"),
    "image/png": lambda data: data.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/webp": lambda data: len(data) > 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP",
    "application/pdf": lambda data: data.startswith(b"%PDF"),
}
_UNSAFE = re.compile(r"[^\w.\-\u4e00-\u9fff]")


def sanitize_filename(name: str) -> str:
    """清洗原始文件名：去路径、控制字符与危险符号，限长 120。"""
    base = Path(name or "attachment").name
    cleaned = _UNSAFE.sub("_", base).strip("._ ") or "attachment"
    return cleaned[:120]


def _detect_type(extension: str, data: bytes) -> str | None:
    expected = ALLOWED_TYPES.get(extension)
    if expected is None:
        return None
    checker = _MAGIC.get(expected)
    return expected if checker is not None and checker(data) else None


def ensure_upload_permission(order: MortgageOrder, current: CurrentUser, stage: str) -> None:
    """办理角色可传任意阶段；销售可补本人报单资料或维护本人单过户阶段资料（D20）。"""
    if "order.case.update" in current.permissions:
        return
    if stage == STAGE_DISBURSED:
        ensure_transfer_write_permission(order, current)
        return
    if (
        stage == "dispatch"
        and "order.appointment.create" in current.permissions
        and order.sales_id == current.id
    ):
        return
    raise AppError("无权限上传该阶段资料", code=40301, status_code=403)


def create_attachment(
    db: Session,
    current: CurrentUser,
    order_id: int,
    upload: UploadFile,
    stage: str,
    category: str,
    request: Request,
) -> OrderAttachment:
    """写入附件：先校验阶段分类与文件，再落盘，最后写库；失败清理半成品文件。"""
    # 026：只有「五分类单资料位」需要订单行锁串行化占用判定；其余上传保持既有不加锁行为，
    # 避免文件读取/落盘 I/O（生产为 OSS）期间锁住订单行，阻塞同订单其它写操作。
    needs_slot_guard = stage == "disbursed" and category in _SINGLE_SLOT_CATEGORIES
    order = order_or_404(db, order_id, for_update=needs_slot_guard)
    ensure_order_writable(order, current)
    ensure_upload_permission(order, current, stage)
    slot_error = attachment_slot_error(stage, category)
    if slot_error is not None:
        field = "stage" if slot_error == "资料阶段不合法" else "category"
        raise AppError(
            slot_error,
            code=42237,
            status_code=422,
            field_errors={field: slot_error},
        )
    assert_action(db, order, OrderAction.UPLOAD_ATTACHMENT)
    if needs_slot_guard:
        # 订单行已加锁，并发第二个请求在此被拒。
        occupied = db.scalar(
            select(OrderAttachment.id)
            .where(
                OrderAttachment.order_id == order.id,
                OrderAttachment.attachment_stage == "disbursed",
                OrderAttachment.category == category,
            )
            .limit(1)
        )
        if occupied is not None:
            raise AppError(
                MSG_SLOT_OCCUPIED,
                code=42246,
                status_code=409,
                field_errors={"file": MSG_SLOT_OCCUPIED},
            )
    original_name = sanitize_filename(upload.filename or "")
    extension = Path(original_name).suffix.lstrip(".").lower()
    if extension not in ALLOWED_TYPES:
        raise AppError(
            "仅支持 JPG/PNG/WebP/PDF",
            code=42235,
            status_code=422,
            field_errors={"file": "仅支持 JPG/PNG/WebP/PDF"},
        )
    declared = (upload.content_type or "").lower()
    if (
        declared
        and declared != "application/octet-stream"
        and declared not in ALLOWED_TYPES.values()
    ):
        raise AppError(
            "附件类型不受支持",
            code=42235,
            status_code=422,
            field_errors={"file": "附件类型不受支持"},
        )

    max_bytes = settings.order_attachment_max_bytes
    data = upload.file.read(max_bytes + 1)
    if not data:
        raise AppError(
            "附件不能为空", code=42236, status_code=422, field_errors={"file": "附件不能为空"}
        )
    if len(data) > max_bytes:
        message = f"附件不能超过 {max_bytes // (1024 * 1024)}MB"
        raise AppError(
            message,
            code=42236,
            status_code=422,
            field_errors={"file": message},
        )
    content_type = _detect_type(extension, data)
    if content_type is None:
        raise AppError(
            "附件内容与扩展名不匹配",
            code=42235,
            status_code=422,
            field_errors={"file": "附件内容与扩展名不匹配"},
        )

    stored = attachment_storage.save_attachment(order.id, extension, data, content_type)

    try:
        attachment = OrderAttachment(
            order_id=order.id,
            attachment_stage=stage,
            category=category,
            original_name=original_name,
            stored_path=stored.key,
            attachment_storage=stored.storage,
            content_type=content_type,
            size_bytes=len(data),
            uploaded_by=current.id,
            uploaded_by_name=current.name,
            uploaded_at=datetime.now(UTC),
        )
        db.add(attachment)
        db.flush()  # 先拿到自增 id，审计里的 attachment_id 才是真实值
        add_event(
            db,
            order,
            "attachment_uploaded",
            "上传附件",
            description=f"{ATTACHMENT_STAGE_LABELS.get(stage, stage)}·{original_name}",
            actor=current,
        )
        record_order_audit(
            db,
            request,
            current,
            "order.attachment.upload",
            order,
            f"上传附件 {original_name}",
            after={
                **order_snapshot(order),
                "attachment_id": attachment.id,
                "attachment_stage": stage,
                "category": category,
                "original_name": original_name,
                "size_bytes": len(data),
            },
        )
        db.commit()
        db.refresh(attachment)
    except Exception:
        db.rollback()
        attachment_storage.remove_attachment(stored.storage, stored.key)
        raise
    return attachment


def summarize_attachments(
    db: Session, current: CurrentUser, order_id: int
) -> AttachmentSummaryResponse:
    """按阶段/分类聚合计数；销售只能读本人订单。"""
    order = order_or_404(db, order_id)
    ensure_order_visible(order, current)
    rows = db.execute(
        select(
            OrderAttachment.attachment_stage,
            OrderAttachment.category,
            func.count(OrderAttachment.id),
        )
        .where(OrderAttachment.order_id == order.id)
        .group_by(OrderAttachment.attachment_stage, OrderAttachment.category)
    ).all()
    buckets: dict[str, dict[str, int]] = {stage: {} for stage in ATTACHMENT_STAGE_ORDER}
    total = 0
    for stage, category, count in rows:
        bucket = buckets.get(stage)
        if bucket is None:
            bucket = buckets["unknown"]
        bucket[category] = int(count)
        total += int(count)
    return AttachmentSummaryResponse(
        total=total,
        stages=[
            AttachmentStageSummary(
                stage=stage,
                total=sum(buckets[stage].values()),
                categories=buckets[stage],
            )
            for stage in ATTACHMENT_STAGE_ORDER
        ],
    )


def delete_attachment(
    db: Session,
    current: CurrentUser,
    order: MortgageOrder,
    attachment: OrderAttachment,
    request: Request,
) -> None:
    """删除附件行与存储对象；先提交数据库再清理，避免提交失败后文件已丢失。"""
    attachment_id = attachment.id
    original_name = attachment.original_name
    storage = attachment.attachment_storage
    key = attachment.stored_path
    ensure_transfer_write_permission(order, current)
    if (
        "order.case.update" not in current.permissions
        and attachment.attachment_stage != STAGE_DISBURSED
    ):
        raise AppError("无访问权限", code=40301, status_code=403)
    assert_action(db, order, OrderAction.DELETE_ATTACHMENT)
    if order.stage == STAGE_DISBURSED and attachment.attachment_stage != STAGE_DISBURSED:
        raise AppError(MSG_DISBURSED_DELETE_LIMIT, code=40930, status_code=409)
    db.delete(attachment)
    db.flush()
    add_event(
        db,
        order,
        "attachment_deleted",
        "删除附件",
        description=original_name,
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.attachment.delete",
        order,
        f"删除附件 {original_name}",
        before={"attachment_id": attachment_id, "original_name": original_name},
    )
    db.commit()
    attachment_storage.remove_attachment(storage, key)


def remove_attachment(
    db: Session,
    current: CurrentUser,
    order_id: int,
    attachment_id: int,
    request: Request,
) -> None:
    """按订单与附件 id 删除，供路由直接调用。"""
    order = order_or_404(db, order_id)
    ensure_order_writable(order, current)
    attachment = find_attachment(db, order_id, attachment_id)
    delete_attachment(db, current, order, attachment, request)


def find_attachment(db: Session, order_id: int, attachment_id: int) -> OrderAttachment:
    if not is_valid_db_id(attachment_id):
        raise AppError(MSG_ATTACHMENT_NOT_FOUND, code=40421, status_code=404)
    attachment = db.scalar(
        select(OrderAttachment).where(
            OrderAttachment.id == attachment_id, OrderAttachment.order_id == order_id
        )
    )
    if attachment is None:
        raise AppError("附件不存在", code=40421, status_code=404)
    return attachment


def open_attachment(attachment: OrderAttachment) -> OpenedObject:
    """打开附件流；对象缺失（历史孤儿或手工删除）按 404 处理。"""
    opened = attachment_storage.open_attachment(
        attachment.attachment_storage, attachment.stored_path
    )
    if opened is None:
        raise AppError("附件文件已丢失", code=40421, status_code=404)
    return opened
