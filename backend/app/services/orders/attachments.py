"""订单附件：本地受限存储，校验扩展名/大小/文件头，删除时同步清理磁盘文件。

生产环境应切换对象存储并保留本服务接口（见规格 §12.7 的 T# 标注）。
"""

import re
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from fastapi import Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.models import MortgageOrder, OrderAttachment
from app.services.auth import CurrentUser
from app.services.orders.common import add_event, order_or_404, record_order_audit

# 开发期落盘根目录锚定 backend/，避免受启动进程 cwd 影响。
BACKEND_ROOT = Path(__file__).resolve().parents[3]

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


def _root() -> Path:
    configured = Path(settings.order_attachment_dir)
    root = configured if configured.is_absolute() else BACKEND_ROOT / configured
    return root


def attachment_path(attachment: OrderAttachment) -> Path:
    """返回附件绝对路径并阻止路径穿越。"""
    root = _root().resolve()
    path = (root / attachment.stored_path).resolve()
    if root not in path.parents:
        raise AppError("附件路径非法", code=40421, status_code=404)
    return path


def _detect_type(extension: str, data: bytes) -> str | None:
    expected = ALLOWED_TYPES.get(extension)
    if expected is None:
        return None
    checker = _MAGIC.get(expected)
    return expected if checker is not None and checker(data) else None


def create_attachment(
    db: Session,
    current: CurrentUser,
    order_id: int,
    upload: UploadFile,
    category: str,
    request: Request,
) -> OrderAttachment:
    """写入附件：先校验再落盘，最后写库；失败清理半成品文件。"""
    order = order_or_404(db, order_id)
    if order.stage == "cancelled":
        raise AppError("已取消订单不能上传附件", code=40930, status_code=409)
    original_name = sanitize_filename(upload.filename or "")
    extension = Path(original_name).suffix.lstrip(".").lower()
    if extension not in ALLOWED_TYPES:
        raise AppError("仅支持 jpg/jpeg/png/webp/pdf 附件", code=42235, status_code=422)
    declared = (upload.content_type or "").lower()
    if (
        declared
        and declared != "application/octet-stream"
        and declared not in ALLOWED_TYPES.values()
    ):
        raise AppError("附件类型不受支持", code=42235, status_code=422)

    max_bytes = settings.order_attachment_max_bytes
    data = upload.file.read(max_bytes + 1)
    if not data:
        raise AppError("附件不能为空", code=42236, status_code=422)
    if len(data) > max_bytes:
        raise AppError(
            f"附件大小不能超过 {max_bytes // (1024 * 1024)}MB",
            code=42236,
            status_code=422,
        )
    content_type = _detect_type(extension, data)
    if content_type is None:
        raise AppError("附件内容与扩展名不匹配", code=42235, status_code=422)

    stored_name = f"{uuid4().hex}.{extension}"
    stored_path = f"{order.id}/{stored_name}"
    target = _root() / stored_path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)

    try:
        attachment = OrderAttachment(
            order_id=order.id,
            category=category,
            original_name=original_name,
            stored_path=stored_path,
            content_type=content_type,
            size_bytes=len(data),
            uploaded_by=current.id,
            uploaded_by_name=current.name,
            uploaded_at=datetime.now(UTC),
        )
        db.add(attachment)
        add_event(
            db,
            order,
            "attachment_uploaded",
            "上传附件",
            description=original_name,
            actor=current,
        )
        record_order_audit(
            db,
            request,
            current,
            "order.attachment.upload",
            order,
            f"上传附件 {original_name}",
            after={"attachment_id": attachment.id, "size_bytes": len(data)},
        )
        db.commit()
        db.refresh(attachment)
    except Exception:
        db.rollback()
        target.unlink(missing_ok=True)
        raise
    return attachment


def delete_attachment(
    db: Session,
    current: CurrentUser,
    order: MortgageOrder,
    attachment: OrderAttachment,
    request: Request,
) -> None:
    """删除附件行与磁盘文件；先提交数据库再删文件，避免提交失败后文件已丢失。"""
    path = attachment_path(attachment)
    db.delete(attachment)
    add_event(
        db,
        order,
        "attachment_deleted",
        "删除附件",
        description=attachment.original_name,
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.attachment.delete",
        order,
        f"删除附件 {attachment.original_name}",
        before={"attachment_id": attachment.id, "original_name": attachment.original_name},
    )
    db.commit()
    path.unlink(missing_ok=True)


def remove_attachment(
    db: Session,
    current: CurrentUser,
    order_id: int,
    attachment_id: int,
    request: Request,
) -> None:
    """按订单与附件 id 删除，供路由直接调用。"""
    order = order_or_404(db, order_id)
    attachment = find_attachment(db, order_id, attachment_id)
    delete_attachment(db, current, order, attachment, request)


def find_attachment(db: Session, order_id: int, attachment_id: int) -> OrderAttachment:
    attachment = db.scalar(
        select(OrderAttachment).where(
            OrderAttachment.id == attachment_id, OrderAttachment.order_id == order_id
        )
    )
    if attachment is None:
        raise AppError("附件不存在", code=40421, status_code=404)
    return attachment
