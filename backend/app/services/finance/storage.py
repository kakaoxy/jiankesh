"""财务收付款凭证存储（049 §6）：本地 `order_attachment_dir/finance/` 或 OSS 前缀。

不复用/不修改既有订单附件 `attachment_storage` 行为；上传前校验由本模块 `read_voucher` 完成，
写入失败统一 503「附件存储暂时不可用」，业务失败不落库、已写文件尽力清理。
"""

import logging
import re
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

import oss2
from fastapi import UploadFile
from oss2.exceptions import OssError

from app.core.config import settings
from app.core.errors import AppError
from app.services.finance.common import (
    CODE_STORAGE_UNAVAILABLE,
    CODE_VOUCHER_INVALID,
    MSG_STORAGE_UNAVAILABLE,
)

logger = logging.getLogger(__name__)

BACKEND_ROOT = Path(__file__).resolve().parents[3]
LOCAL_BACKEND = "local"
OSS_BACKEND = "oss"
OSS_FINANCE_PREFIX = "finance-attachments"
LOCAL_FINANCE_DIR = "finance"
XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_OSS_TIMEOUT_SECONDS = 5

ALLOWED_VOUCHER_TYPES: dict[str, str] = {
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


@dataclass(frozen=True)
class VoucherUpload:
    """已通过校验、尚未落盘的凭证内容。"""

    name: str
    extension: str
    content_type: str
    data: bytes


@dataclass(frozen=True)
class StoredVoucher:
    storage: str
    key: str
    name: str


@dataclass(frozen=True)
class StoredImportFile:
    storage: str
    key: str


def sanitize_filename(name: str) -> str:
    """清洗原始文件名：去路径、控制字符与危险符号，限长 120（超长时保留扩展名）。"""
    base = Path(name or "attachment").name
    cleaned = _UNSAFE.sub("_", base).strip("._ ") or "attachment"
    if len(cleaned) <= 120:
        return cleaned
    suffix = Path(cleaned).suffix
    if not suffix or len(suffix) >= 120:
        return cleaned[:120]
    stem = cleaned[: -len(suffix)].rstrip("._ ")
    return f"{stem[: 120 - len(suffix)].rstrip('._ ')}{suffix}"


def _invalid(message: str) -> AppError:
    return AppError(
        message,
        code=CODE_VOUCHER_INVALID,
        status_code=422,
        field_errors={"voucher": message},
    )


def _detect_type(extension: str, data: bytes) -> str | None:
    expected = ALLOWED_VOUCHER_TYPES.get(extension)
    if expected is None:
        return None
    checker = _MAGIC.get(expected)
    return expected if checker is not None and checker(data) else None


def read_voucher(upload: UploadFile | None) -> VoucherUpload | None:
    """校验可选取的凭证文件（扩展名/声明类型/大小/文件头）；失败 422 fieldErrors.voucher。

    `upload` 为 None 或未选择文件（filename 为空）时视为未上传凭证，返回 None。
    """
    if upload is None:
        return None
    filename = upload.filename or ""
    if not filename.strip():
        return None
    original_name = sanitize_filename(filename)
    extension = Path(original_name).suffix.lstrip(".").lower()
    if extension not in ALLOWED_VOUCHER_TYPES:
        raise _invalid("仅支持 PDF/JPG/PNG/WebP")
    declared = (upload.content_type or "").lower()
    if (
        declared
        and declared != "application/octet-stream"
        and declared not in ALLOWED_VOUCHER_TYPES.values()
    ):
        raise _invalid("凭证类型不受支持")
    max_bytes = settings.finance_voucher_max_bytes
    stream = upload.file
    data = stream.read(max_bytes + 1)
    if not data:
        raise _invalid("凭证不能为空")
    if len(data) > max_bytes:
        raise _invalid(f"凭证不能超过 {max_bytes // (1024 * 1024)}MB")
    content_type = _detect_type(extension, data)
    if content_type is None:
        raise _invalid("凭证内容与扩展名不匹配")
    return VoucherUpload(
        name=original_name, extension=extension, content_type=content_type, data=data
    )


def _local_root() -> Path:
    configured = Path(settings.order_attachment_dir)
    return configured if configured.is_absolute() else BACKEND_ROOT / configured


def _local_path(key: str) -> Path:
    root = _local_root().resolve()
    path = (root / key).resolve()
    if root not in path.parents:
        raise AppError(MSG_STORAGE_UNAVAILABLE, code=CODE_STORAGE_UNAVAILABLE, status_code=503)
    return path


def _bucket() -> oss2.Bucket:
    endpoint = settings.oss_endpoint.rstrip("/")
    auth = oss2.Auth(settings.oss_access_key_id, settings.oss_access_key_secret)
    return oss2.Bucket(auth, endpoint, settings.oss_bucket, connect_timeout=_OSS_TIMEOUT_SECONDS)


def _unavailable(exc: Exception | None = None) -> AppError:
    if exc is not None:
        logger.warning("finance_voucher_storage_unavailable", exc_info=exc)
    return AppError(MSG_STORAGE_UNAVAILABLE, code=CODE_STORAGE_UNAVAILABLE, status_code=503)


def store_voucher(voucher: VoucherUpload) -> StoredVoucher:
    """写入凭证字节；本地/OSS 失败统一 503。返回的 name 已清洗且 <=120。"""
    if settings.order_attachment_backend == OSS_BACKEND:
        key = f"{OSS_FINANCE_PREFIX}/{uuid4().hex}.{voucher.extension}"
        try:
            _bucket().put_object(
                key,
                voucher.data,
                headers={"Content-Type": voucher.content_type, "Cache-Control": "private"},
            )
        except OssError as exc:
            raise _unavailable(exc) from exc
        return StoredVoucher(storage=OSS_BACKEND, key=key, name=voucher.name)

    key = f"{LOCAL_FINANCE_DIR}/{uuid4().hex}.{voucher.extension}"
    temp: Path | None = None
    try:
        path = _local_path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        # 先写同目录临时文件再原子替换：写入/落位失败不留下部分凭证文件。
        temp = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
        temp.write_bytes(voucher.data)
        temp.replace(path)
        temp = None
    except OSError as exc:
        if temp is not None:
            with suppress(OSError):
                temp.unlink(missing_ok=True)
        raise _unavailable(exc) from exc
    except AppError:
        raise
    return StoredVoucher(storage=LOCAL_BACKEND, key=key, name=voucher.name)


def remove_voucher(storage: str, key: str) -> None:
    """尽力清理已写文件/对象；失败仅记日志，不改变业务错误。"""
    try:
        if storage == OSS_BACKEND:
            _bucket().delete_object(key)
            return
        _local_path(key).unlink(missing_ok=True)
    except Exception:
        logger.warning(
            "finance_voucher_cleanup_failed storage=%s key=%s", storage, key, exc_info=True
        )


def store_import_original(data: bytes, extension: str = "xlsx") -> StoredImportFile:
    """保存回款导入原件（私有存储）；沿用本地/OSS 与尽力清理约定，不改动单笔凭证路径。"""
    if settings.order_attachment_backend == OSS_BACKEND:
        key = f"{OSS_FINANCE_PREFIX}/imports/{uuid4().hex}.{extension}"
        try:
            _bucket().put_object(
                key,
                data,
                headers={
                    "Content-Type": XLSX_MEDIA_TYPE,
                    "Cache-Control": "private",
                },
            )
        except OssError as exc:
            raise _unavailable(exc) from exc
        return StoredImportFile(storage=OSS_BACKEND, key=key)

    key = f"{LOCAL_FINANCE_DIR}/imports/{uuid4().hex}.{extension}"
    temp: Path | None = None
    try:
        path = _local_path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
        temp.write_bytes(data)
        temp.replace(path)
        temp = None
    except OSError as exc:
        if temp is not None:
            with suppress(OSError):
                temp.unlink(missing_ok=True)
        raise _unavailable(exc) from exc
    except AppError:
        raise
    return StoredImportFile(storage=LOCAL_BACKEND, key=key)


def read_import_original(storage: str, key: str) -> bytes:
    """读取私有导入原件；用于后台解析，不暴露为公开下载地址。"""
    try:
        if storage == OSS_BACKEND:
            return bytes(_bucket().get_object(key).read())
        return _local_path(key).read_bytes()
    except Exception as exc:
        raise _unavailable(exc) from exc
