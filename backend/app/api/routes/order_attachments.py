"""按揭订单附件路由：上传、汇总、下载/预览（流式响应）与删除。

挂载在 `app.api.routes.orders` 的 `/orders` 路由下，路径与依赖权限保持原样。
"""

from collections.abc import Callable, Iterator
from typing import Annotated, BinaryIO
from urllib.parse import quote

from fastapi import APIRouter, File, Form, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.api.deps import CurrentUserDep, require_password_changed
from app.api.routes.order_deps import ATTACHMENT_UPLOAD, TRANSFER_WRITE, DbDep
from app.schemas.order import (
    AttachmentCategory,
    AttachmentResponse,
    AttachmentStage,
    AttachmentSummaryResponse,
)
from app.services import orders as order_service

# tags 由挂载方 `orders.router`（tags=["orders"]）统一附加，避免重复 tag。
router = APIRouter(prefix="/{order_id}/attachments")


def _content_disposition(filename: str, *, inline: bool = False) -> str:
    """附件下载/预览头：ASCII 兜底 + UTF-8 百分号编码，避免中文名被截断。"""
    kind = "inline" if inline else "attachment"
    encoded = quote(filename, safe="")
    return f"{kind}; filename=\"attachment\"; filename*=UTF-8''{encoded}"


def _iter_stream(stream: BinaryIO, chunk_size: int = 64 * 1024) -> Iterator[bytes]:
    while chunk := stream.read(chunk_size):
        yield chunk


class _ClosingStreamingResponse(StreamingResponse):
    """客户端中途断开时 Starlette 不执行 background 任务，这里兜底关闭底层流。"""

    def __init__(
        self,
        content: Iterator[bytes],
        *,
        on_close: Callable[[], None],
        media_type: str,
        headers: dict[str, str],
    ) -> None:
        super().__init__(content, media_type=media_type, headers=headers)
        self._on_close = on_close

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._on_close()


def _attachment_response(attachment) -> AttachmentResponse:
    return AttachmentResponse.model_validate(attachment).model_copy(
        update={
            "download_url": (f"/api/v1/orders/{attachment.order_id}/attachments/{attachment.id}")
        }
    )


@router.post(
    "",
    response_model=AttachmentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=ATTACHMENT_UPLOAD,
)
def upload_attachment(
    order_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
    file: Annotated[UploadFile, File()],
    stage: Annotated[AttachmentStage, Form()],
    category: Annotated[AttachmentCategory, Form()],
) -> AttachmentResponse:
    attachment = order_service.create_attachment(
        db, current, order_id, file, stage, category, request
    )
    return _attachment_response(attachment)


@router.get("", response_model=AttachmentSummaryResponse)
def attachment_summary(
    order_id: int,
    current: CurrentUserDep,
    db: DbDep,
) -> AttachmentSummaryResponse:
    require_password_changed(current)
    return order_service.summarize_attachments(db, current, order_id)


@router.get("/{attachment_id}")
def download_attachment(
    order_id: int,
    attachment_id: int,
    current: CurrentUserDep,
    db: DbDep,
    inline: bool = False,
) -> StreamingResponse:
    require_password_changed(current)
    attachment, _ = order_service.get_attachment_for_download(db, current, order_id, attachment_id)
    opened = order_service.open_attachment(attachment)
    headers = {"Content-Disposition": _content_disposition(attachment.original_name, inline=inline)}
    if opened.content_length is not None:
        headers["Content-Length"] = str(opened.content_length)
    return _ClosingStreamingResponse(
        _iter_stream(opened.stream),
        on_close=opened.close,
        media_type=attachment.content_type,
        headers=headers,
    )


@router.delete(
    "/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=TRANSFER_WRITE,
)
def delete_attachment(
    order_id: int,
    attachment_id: int,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> None:
    order_service.remove_attachment(db, current, order_id, attachment_id, request)
