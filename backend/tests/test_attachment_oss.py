"""OSS 附件存储分支：用内存假桶验证上传、流式下载与版本清理，不联网。"""

import logging
from io import BytesIO

import pytest
from oss2.exceptions import AccessDenied, NoSuchKey, ServerError
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from test_orders import ORIGIN, _create_order, _dispatch
from test_orders import order_env as _shared_order_env  # noqa: F401

from app.core.config import settings
from app.models import OrderAttachment, OrderEvent
from app.services.orders import attachment_storage

ORDERS = "/api/v1/orders"


class FakeGetResult:
    def __init__(self, data: bytes) -> None:
        self.content_length = len(data)
        self.stream = BytesIO(data)

    def read(self, amt: int | None = None) -> bytes:
        return self.stream.read(amt)

    def close(self) -> None:
        self.stream.close()


class FakeVersion:
    def __init__(self, key: str, versionid: str) -> None:
        self.key = key
        self.versionid = versionid


class FakeVersions:
    def __init__(
        self,
        versions: list[FakeVersion],
        delete_marker: list[FakeVersion] | None = None,
        truncated: bool = False,
        next_key: str = "",
        next_version: str = "",
    ) -> None:
        self.versions = versions
        self.delete_marker = delete_marker or []
        self.is_truncated = truncated
        self.next_key_marker = next_key
        self.next_versionid_marker = next_version


class FakeBucket:
    """只实现存储层用到的四个方法；版本列表固定两页，验证分页清理。"""

    def __init__(self) -> None:
        self.objects: dict[str, dict] = {}
        self.deleted_versions: list[str] = []
        self.put_fail: Exception | None = None
        self.get_fail: Exception | None = None
        self.delete_fail: Exception | None = None

    def put_object(self, key: str, data: bytes, headers: dict | None = None, **kwargs) -> None:
        if self.put_fail is not None:
            raise self.put_fail
        self.objects[key] = {
            "data": bytes(data),
            "headers": dict(headers or {}),
            "versions": ["v1", "v2"],
        }

    def get_object(self, key: str) -> FakeGetResult:
        if self.get_fail is not None:
            raise self.get_fail
        item = self.objects.get(key)
        if item is None:
            raise NoSuchKey(404, {}, b"", {"Code": "NoSuchKey"})
        return FakeGetResult(item["data"])

    def list_object_versions(self, prefix: str = "", key_marker: str = "", **kwargs):
        item = self.objects.get(prefix)
        if item is None:
            return FakeVersions([])
        if not key_marker:
            return FakeVersions(
                [FakeVersion(prefix, "v1"), FakeVersion(prefix, "v2")],
                delete_marker=[FakeVersion(prefix, "dm1")],
                truncated=True,
                next_key="next-page",
            )
        return FakeVersions([FakeVersion(prefix, "v3")])

    def delete_object(self, key: str, params: dict | None = None, **kwargs) -> None:
        if self.delete_fail is not None:
            raise self.delete_fail
        versionid = (params or {}).get("versionId", "")
        self.deleted_versions.append(versionid)
        item = self.objects.get(key)
        if item is not None and versionid in item["versions"]:
            item["versions"].remove(versionid)


@pytest.fixture
def fake_bucket(monkeypatch: pytest.MonkeyPatch) -> FakeBucket:
    bucket = FakeBucket()
    monkeypatch.setattr(settings, "order_attachment_backend", "oss")
    monkeypatch.setattr(settings, "oss_attachment_prefix", "test-attachments")
    monkeypatch.setattr(attachment_storage, "_bucket", lambda: bucket)
    return bucket


@pytest.fixture(name="order_env")
def _order_env_fixture(request: pytest.FixtureRequest) -> dict:
    return request.getfixturevalue("_shared_order_env")


def _uploaded_attachment(client, order_env, png: bytes) -> dict:
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("测试凭证.png", png, "image/png")},
        data={"stage": "dispatch", "category": "property"},
        headers=ORIGIN,
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_oss_upload_download_and_version_cleanup(
    client, order_env, fake_bucket: FakeBucket, db: Session
):
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 8
    attachment = _uploaded_attachment(client, order_env, png)

    row = db.get(OrderAttachment, attachment["id"])
    assert row is not None
    assert row.attachment_storage == "oss"
    assert row.stored_path.startswith(f"test-attachments/{row.order_id}/")
    stored = fake_bucket.objects[row.stored_path]
    assert stored["data"] == png
    assert stored["headers"]["Content-Type"] == "image/png"

    download = client.get(attachment["download_url"], headers=ORIGIN)
    assert download.status_code == 200
    assert download.content == png
    assert download.headers["content-type"] == "image/png"
    assert download.headers["content-length"] == str(len(png))
    disposition = download.headers["content-disposition"]
    assert "filename*=UTF-8''" in disposition
    assert "%E6%B5%8B%E8%AF%95%E5%87%AD%E8%AF%81.png" in disposition

    removed = client.delete(attachment["download_url"], headers=ORIGIN)
    assert removed.status_code == 204
    assert fake_bucket.deleted_versions == ["v1", "v2", "dm1", "v3"]
    assert fake_bucket.objects[row.stored_path]["versions"] == []
    assert db.scalar(select(func.count()).select_from(OrderAttachment)) == 0


def test_oss_download_missing_object_returns_404(client, order_env, fake_bucket: FakeBucket):
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 8
    attachment = _uploaded_attachment(client, order_env, png)
    fake_bucket.get_fail = NoSuchKey(404, {}, b"", {"Code": "NoSuchKey"})

    response = client.get(attachment["download_url"], headers=ORIGIN)
    assert response.status_code == 404
    assert response.json()["code"] == 40421


def test_oss_download_storage_error_returns_503(client, order_env, fake_bucket: FakeBucket):
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 8
    attachment = _uploaded_attachment(client, order_env, png)
    fake_bucket.get_fail = AccessDenied(403, {}, b"", {"Code": "AccessDenied"})

    response = client.get(attachment["download_url"], headers=ORIGIN)
    assert response.status_code == 503
    assert response.json()["code"] == 50301


def test_oss_upload_failure_leaves_no_row_or_event(
    client, order_env, fake_bucket: FakeBucket, db: Session
):
    fake_bucket.put_fail = ServerError(500, {}, b"", {"Code": "InternalError"})
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)

    response = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("测试凭证.png", b"\x89PNG\r\n\x1a\n" + b"x" * 8, "image/png")},
        data={"stage": "dispatch", "category": "property"},
        headers=ORIGIN,
    )
    assert response.status_code == 503
    assert response.json()["code"] == 50301
    assert db.scalar(select(func.count()).select_from(OrderAttachment)) == 0
    assert (
        db.scalar(
            select(func.count())
            .select_from(OrderEvent)
            .where(OrderEvent.event_type == "attachment_uploaded")
        )
        == 0
    )


def test_oss_purge_failure_keeps_business_delete(
    client, order_env, fake_bucket: FakeBucket, db: Session, caplog
):
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 8
    attachment = _uploaded_attachment(client, order_env, png)
    fake_bucket.delete_fail = ServerError(500, {}, b"", {"Code": "InternalError"})

    with caplog.at_level(logging.WARNING, logger="app.services.orders.attachment_storage"):
        response = client.delete(attachment["download_url"], headers=ORIGIN)
    assert response.status_code == 204
    assert db.scalar(select(func.count()).select_from(OrderAttachment)) == 0
    assert "attachment_cleanup_failed" in caplog.text


def test_local_path_traversal_is_rejected(monkeypatch: pytest.MonkeyPatch):
    from app.core.errors import AppError

    monkeypatch.setattr(settings, "order_attachment_backend", "local")
    with pytest.raises(AppError):
        attachment_storage.open_attachment("local", "../outside.png")
