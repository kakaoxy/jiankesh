"""订单附件存储：统一本地磁盘与阿里云 OSS 的写入、读取与清理。

生产使用 OSS（桶已开启版本控制），开发默认本地磁盘；由
``ORDER_ATTACHMENT_BACKEND`` 切换。下载返回流式句柄，避免整文件进内存；
删除按版本清理，避免残留历史副本。业务校验（扩展名/大小/文件头）由
``attachments.py`` 负责，本模块只处理字节与位置。
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO
from uuid import uuid4

import oss2
from oss2.exceptions import NoSuchKey, OssError

from app.core.config import settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)

# 相对路径锚定 backend/，避免受启动进程 cwd 影响。
BACKEND_ROOT = Path(__file__).resolve().parents[3]
LOCAL_BACKEND = "local"
OSS_BACKEND = "oss"

_OSS_TIMEOUT_SECONDS = 5


@dataclass(frozen=True)
class StoredObject:
    """已写入的附件位置：storage 为 local/oss，key 为相对路径或 OSS key。"""

    storage: str
    key: str


@dataclass(frozen=True)
class OpenedObject:
    """可流式读取的附件句柄；content_length 可能为空（历史本地文件）。

    OSS 的 GetObjectResult 用自身 close 释放 HTTP 连接，不能直接关 ``stream``。
    """

    stream: BinaryIO
    content_length: int | None = None
    closer: Callable[[], None] | None = None

    def close(self) -> None:
        if self.closer is not None:
            self.closer()
            return
        close = getattr(self.stream, "close", None)
        if close is not None:
            close()


def _local_root() -> Path:
    configured = Path(settings.order_attachment_dir)
    return configured if configured.is_absolute() else BACKEND_ROOT / configured


def _local_path(key: str) -> Path:
    """把数据库里的相对路径解析为绝对路径，并阻止路径穿越。"""
    root = _local_root().resolve()
    path = (root / key).resolve()
    if root not in path.parents:
        raise AppError("附件路径非法", code=40421, status_code=404)
    return path


def _prefix() -> str:
    prefix = settings.oss_attachment_prefix.strip("/")
    return f"{prefix}/" if prefix else ""


def _bucket() -> oss2.Bucket:
    endpoint = settings.oss_endpoint.rstrip("/")
    auth = oss2.Auth(settings.oss_access_key_id, settings.oss_access_key_secret)
    return oss2.Bucket(auth, endpoint, settings.oss_bucket, connect_timeout=_OSS_TIMEOUT_SECONDS)


def _unavailable(exc: Exception) -> AppError:
    logger.warning("attachment_storage_unavailable", exc_info=exc)
    return AppError("附件存储暂时不可用", code=50301, status_code=503)


def save_attachment(order_id: int, extension: str, data: bytes, content_type: str) -> StoredObject:
    """写入附件字节并返回存储位置；OSS 失败统一转 503。"""
    if settings.order_attachment_backend == OSS_BACKEND:
        key = f"{_prefix()}{order_id}/{uuid4().hex}.{extension}"
        try:
            _bucket().put_object(
                key,
                data,
                headers={"Content-Type": content_type, "Cache-Control": "private"},
            )
        except OssError as exc:
            raise _unavailable(exc) from exc
        return StoredObject(storage=OSS_BACKEND, key=key)

    key = f"{order_id}/{uuid4().hex}.{extension}"
    path = _local_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return StoredObject(storage=LOCAL_BACKEND, key=key)


def open_attachment(storage: str, key: str) -> OpenedObject | None:
    """打开附件用于流式下载；对象缺失返回 None，存储故障抛 503。"""
    if storage == OSS_BACKEND:
        try:
            result = _bucket().get_object(key)
        except NoSuchKey:
            return None
        except OssError as exc:
            if exc.status == 404:
                return None
            raise _unavailable(exc) from exc
        return OpenedObject(
            stream=result,
            content_length=result.content_length,
            closer=result.close,
        )

    path = _local_path(key)
    if not path.is_file():
        return None
    return OpenedObject(stream=path.open("rb"), content_length=path.stat().st_size)


def remove_attachment(storage: str, key: str) -> None:
    """尽力删除附件；本地删文件，OSS 删除全部历史版本（含 delete marker）。

    清理失败只记录日志，不影响业务结果；孤儿对象可按日志中的 key 排查。
    """
    try:
        if storage == OSS_BACKEND:
            _delete_all_versions(key)
            return
        _local_path(key).unlink(missing_ok=True)
    except Exception:
        logger.warning(
            "attachment_cleanup_failed storage=%s key=%s",
            storage,
            key,
            exc_info=True,
        )


def _delete_all_versions(key: str) -> None:
    bucket = _bucket()
    key_marker = ""
    version_marker = ""
    while True:
        result = bucket.list_object_versions(
            prefix=key,
            key_marker=key_marker,
            versionid_marker=version_marker,
        )
        for item in [*result.versions, *result.delete_marker]:
            if item.key == key:
                bucket.delete_object(key, params={"versionId": item.versionid})
        if not result.is_truncated:
            return
        key_marker = result.next_key_marker
        version_marker = result.next_versionid_marker
