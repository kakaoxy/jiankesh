"""真实 OSS 连通性检查（默认跳过）。

运行方式（凭据用一次性环境变量提供，不要写进仓库）：

    ATTACHMENT_OSS_INTEGRATION=1 \
    ORDER_ATTACHMENT_BACKEND=oss \
    OSS_ENDPOINT=https://oss-cn-shanghai-internal.aliyuncs.com \
    OSS_BUCKET=jiankesh-order \
    OSS_ACCESS_KEY_ID=... OSS_ACCESS_KEY_SECRET=... \
    uv run pytest tests/test_attachment_oss_integration.py -q

它会写入一个临时对象、读取校验、删除并确认版本全部清空。
"""

import os
import time
from uuid import uuid4

import pytest

from app.core.config import settings
from app.services.orders import attachment_storage

REQUIRED_ENV = (
    "ORDER_ATTACHMENT_BACKEND",
    "OSS_ENDPOINT",
    "OSS_BUCKET",
    "OSS_ACCESS_KEY_ID",
    "OSS_ACCESS_KEY_SECRET",
)

pytestmark = pytest.mark.skipif(
    os.environ.get("ATTACHMENT_OSS_INTEGRATION") != "1"
    or any(not os.environ.get(name) for name in REQUIRED_ENV)
    or os.environ.get("ORDER_ATTACHMENT_BACKEND") != "oss",
    reason="需要 ATTACHMENT_OSS_INTEGRATION=1 且提供 OSS_* 环境变量",
)


def test_real_oss_roundtrip(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "order_attachment_backend", "oss")
    payload = b"\x89PNG\r\n\x1a\n" + uuid4().bytes * 2
    stored = attachment_storage.save_attachment(
        order_id=10**9, extension="png", data=payload, content_type="image/png"
    )

    try:
        opened = attachment_storage.open_attachment(stored.storage, stored.key)
        assert opened is not None, "写入后应能读回对象"
        assert opened.content_length == len(payload)
        assert opened.stream.read() == payload
        opened.close()
    finally:
        attachment_storage.remove_attachment(stored.storage, stored.key)

    result = None
    for _ in range(10):
        result = attachment_storage._bucket().list_object_versions(prefix=stored.key)
        if not result.versions and not result.delete_marker:
            break
        time.sleep(0.5)
    assert result is not None
    assert not result.versions, "删除后不应残留历史版本"
    assert not result.delete_marker, "删除后不应残留删除标记"
    assert attachment_storage.open_attachment(stored.storage, stored.key) is None
