"""2026-12-17 第五轮审查回归（API 契约）。

覆盖：
- 幂等同键不同体拒绝：JSON 规范化（键序/空白/转义）、urlencoded 字段（顺序/编码）、
  multipart（字段 + UploadFile 内容摘要，忽略 boundary）均按内容判定；
- 同键同体重放首次 201；同键不同体 409 `40935`；同键并发同体 409 `40934`、不同体 `40935`；
- 失败请求清理占位/哈希后，同键换内容可重试；
- `Idempotency-Key` >128 字符显式 422 `42201` 中文 + fieldErrors，恰好 128 可用，
  空 key 按未携带处理，非幂等路径不校验长度；
- 迁移 0028 之前的历史记录（request_hash 为空）不被误回放；
- 请求体上限（默认 settings.order_attachment_max_bytes * 2，测试用独立 app 配置小阈值）
  413 中文 JSON：Content-Length 预判与流式读取超限，保留 request_id 与安全响应头，
  且不产生幂等占位；
- 404 / 405 中文契约，405 保留 Allow。

测试数据全部为虚构；仅使用隔离测试库（conftest 的 TEST_DATABASE_URL）。
"""

# ruff: noqa: F811

import json
import re
import threading
from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker
from test_finance import (  # noqa: F401
    ADMIN_ACCOUNT,
    ADMIN_PASSWORD,
    ORIGIN,
    _count,
    add_order,
    finance_env,
)
from test_finance import (
    ORDERS as FINANCE_ORDERS,
)
from test_orders import _order_payload, order_env  # noqa: F401

import app.core.idempotency as idempotency_module
import app.services.finance as finance_service
from app.core.config import settings
from app.core.security import hash_session_token
from app.main import create_app
from app.models import FinancePayment, IdempotencyRecord, MortgageOrder

IDEM_HEADER = "Idempotency-Key"
ORDERS_API = "/api/v1/orders"
LOGIN_API = "/api/v1/auth/login"
CJK_RE = re.compile(r"[\u4e00-\u9fff]")


@pytest.fixture
def small_limit_client() -> Generator[TestClient, None, None]:
    """独立 app + 小上限（128 字节）：全局上限在 create_app 时快照，不能运行时猴子补丁。"""
    with TestClient(create_app(max_body_size=128)) as small_client:
        yield small_client


@pytest.fixture(autouse=True)
def _idempotency_test_env(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    """让幂等中间件读写测试库，并补齐迁移 0023 的唯一索引（create_all 不建索引）。"""
    factory = sessionmaker(bind=db.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(idempotency_module, "SessionLocal", factory)
    db.execute(
        text(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_idempotency_records_key "
            "ON idempotency_records (token_hash, method, path, idem_key)"
        )
    )
    db.commit()


def _payment(
    client: TestClient,
    finance_id: int,
    today: str,
    *,
    amount: str = "1000.00",
    key: str | None = None,
    remark: str | None = None,
):
    data: dict[str, str] = {"amount": amount, "paid_date": today}
    if remark is not None:
        data["remark"] = remark
    headers = {IDEM_HEADER: key} if key is not None else None
    return client.post(f"{FINANCE_ORDERS}/{finance_id}/payments", data=data, headers=headers)


def _post_form(client: TestClient, finance_id: int, content: str, key: str):
    return client.post(
        f"{FINANCE_ORDERS}/{finance_id}/payments",
        content=content.encode("utf-8"),
        headers={"content-type": "application/x-www-form-urlencoded", IDEM_HEADER: key},
    )


def _multipart_body(
    boundary: str,
    fields: list[tuple[str, str]],
    files: list[tuple[str, str, str, bytes]],
) -> bytes:
    chunks: list[bytes] = []
    for name, value in fields:
        chunks.extend(
            [
                f"--{boundary}\r\n".encode(),
                f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode(),
                value.encode("utf-8"),
                b"\r\n",
            ]
        )
    for name, filename, content_type, payload in files:
        chunks.extend(
            [
                f"--{boundary}\r\n".encode(),
                (
                    f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'
                ).encode(),
                f"Content-Type: {content_type}\r\n\r\n".encode(),
                payload,
                b"\r\n",
            ]
        )
    chunks.append(f"--{boundary}--\r\n".encode())
    return b"".join(chunks)


def _bearer_login(client: TestClient) -> str:
    response = client.post(
        LOGIN_API,
        json={"account": ADMIN_ACCOUNT, "password": ADMIN_PASSWORD},
        headers={**ORIGIN, "X-Client": "miniapp"},
    )
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    assert token
    # /orders* 幂等仍只认 Bearer；清掉 order_env 的 Cookie，避免混用会话来源。
    client.cookies.clear()
    return token


# ---------- 1. JSON / 表单 / multipart 请求体指纹 ----------


def test_json_same_key_canonical_body_replays_and_different_body_conflicts(
    client: TestClient, order_env: dict, db: Session
) -> None:
    """JSON 键序/空白/转义不影响哈希；同键改内容必须 409 40935 且不再写库。"""
    token = _bearer_login(client)
    payload = _order_payload(customer_name="测试客户甲")
    headers = {"Authorization": f"Bearer {token}", IDEM_HEADER: "order-json-key-1"}

    first_body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    first = client.post(
        ORDERS_API,
        content=first_body,
        headers={**headers, "content-type": "application/json; charset=utf-8"},
    )
    assert first.status_code == 201, first.text
    assert _count(db, MortgageOrder) == 1

    # 键序打乱 + indent 空白 + 中文转义为 \\uXXXX + 无 charset：同一逻辑 JSON 视为同体。
    reordered = dict(reversed(list(payload.items())))
    replay = client.post(
        ORDERS_API,
        content=json.dumps(reordered, ensure_ascii=True, indent=2).encode("utf-8"),
        headers={**headers, "content-type": "application/json"},
    )
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    assert _count(db, MortgageOrder) == 1

    changed = {**payload, "customer_name": "测试客户乙"}
    conflict = client.post(ORDERS_API, json=changed, headers=headers)
    assert conflict.status_code == 409, conflict.text
    body = conflict.json()
    assert body["code"] == 40935
    assert "不同" in body["message"] and CJK_RE.search(body["message"])
    assert body["request_id"]
    assert _count(db, MortgageOrder) == 1

    # 冲突不破坏首次记录：原请求体仍可回放首次响应。
    again = client.post(
        ORDERS_API,
        content=first_body,
        headers={**headers, "content-type": "application/json"},
    )
    assert again.status_code == 201, again.text
    assert again.json() == first.json()
    assert _count(db, MortgageOrder) == 1


def test_form_same_key_replays_by_fields_and_different_body_conflicts(
    client: TestClient, finance_env: dict
) -> None:
    """urlencoded：字段顺序与百分号大小写不影响哈希；改金额 409 40935。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9101, advance=False, d0_offset=10)
    key = "form-body-key"

    first = _post_form(
        client,
        finance.id,
        f"amount=1000.00&paid_date={today}&remark=%E6%B5%8B%E8%AF%95%E5%A4%87%E6%B3%A8",
        key,
    )
    assert first.status_code == 201, first.text
    replay = _post_form(
        client,
        finance.id,
        f"paid_date={today}&remark=%e6%b5%8b%e8%af%95%e5%a4%87%e6%b3%a8&amount=1000.00",
        key,
    )
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1

    changed = _post_form(
        client,
        finance.id,
        f"paid_date={today}&remark=%e6%b5%8b%e8%af%95%e5%a4%87%e6%b3%a8&amount=1500.00",
        key,
    )
    assert changed.status_code == 409, changed.text
    body = changed.json()
    assert body["code"] == 40935
    assert "不同" in body["message"] and CJK_RE.search(body["message"])
    assert body["request_id"]
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1

    again = _post_form(
        client,
        finance.id,
        f"amount=1000.00&paid_date={today}&remark=%E6%B5%8B%E8%AF%95%E5%A4%87%E6%B3%A8",
        key,
    )
    assert again.status_code == 201, again.text
    assert again.json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_multipart_same_key_ignores_boundary_and_detects_field_or_file_change(
    client: TestClient, finance_env: dict
) -> None:
    """multipart：同字段+同文件内容不同 boundary 重放；改字段或改文件内容 409 40935。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9103, advance=False, d0_offset=10)
    key = "multipart-body-key"
    url = f"{FINANCE_ORDERS}/{finance.id}/payments"
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    fields = [("amount", "1000.00"), ("paid_date", today), ("remark", "测试备注")]
    files = [("voucher", "receipt.png", "image/png", png)]

    def send(boundary: str, form_fields: list[tuple[str, str]], form_files: list[tuple]):
        return client.post(
            url,
            content=_multipart_body(boundary, form_fields, form_files),
            headers={
                "content-type": f"multipart/form-data; boundary={boundary}",
                IDEM_HEADER: key,
            },
        )

    first = send("----r5-boundary-aaa", fields, files)
    assert first.status_code == 201, first.text
    replay = send("----r5-boundary-bbb", fields, files)
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1

    changed_fields = [("amount", "1500.00"), ("paid_date", today), ("remark", "测试备注")]
    conflict = send("----r5-boundary-ccc", changed_fields, files)
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["code"] == 40935
    assert CJK_RE.search(conflict.json()["message"])
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1

    other_png = png[:-1] + b"\x01"
    conflict_file = send(
        "----r5-boundary-ddd", fields, [("voucher", "receipt.png", "image/png", other_png)]
    )
    assert conflict_file.status_code == 409, conflict_file.text
    assert conflict_file.json()["code"] == 40935
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1

    # filename / part Content-Type 会影响路由的文件名校验与落库 original_name，必须参与指纹。
    renamed = send(
        "----r5-boundary-renamed",
        fields,
        [("voucher", "receipt.txt", "image/png", png)],
    )
    assert renamed.status_code == 409, renamed.text
    assert renamed.json()["code"] == 40935
    retyped = send(
        "----r5-boundary-retyped",
        fields,
        [("voucher", "receipt.png", "text/plain", png)],
    )
    assert retyped.status_code == 409, retyped.text
    assert retyped.json()["code"] == 40935
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1

    # 冲突不覆盖首次记录：原 multipart 内容（任意新 boundary）仍回放首次 201。
    again = send("----r5-boundary-eee", fields, files)
    assert again.status_code == 201, again.text
    assert again.json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_failed_request_clears_hash_so_same_key_can_retry_with_corrected_body(
    client: TestClient, finance_env: dict
) -> None:
    """首次 422 清理占位与哈希；同键改为合法金额可正常执行并落新哈希。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9104, advance=False, d0_offset=10)
    key = "retry-corrected-body"

    over = _payment(client, finance.id, today, amount="999999.00", key=key)
    assert over.status_code == 422, over.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0

    ok = _payment(client, finance.id, today, amount="100.00", key=key)
    assert ok.status_code == 201, ok.text
    replay = _payment(client, finance.id, today, amount="100.00", key=key)
    assert replay.status_code == 201, replay.text
    assert replay.json() == ok.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


# ---------- 2. Idempotency-Key 长度与空值 ----------


def test_idempotency_key_length_boundaries(
    client: TestClient, order_env: dict, db: Session
) -> None:
    """129 字符显式 422 中文 + fieldErrors；恰好 128 字符可幂等重放。"""
    token = _bearer_login(client)
    payload = _order_payload(customer_name="测试客户丙")
    auth = {"Authorization": f"Bearer {token}"}

    too_long = "k" * 129
    rejected = client.post(ORDERS_API, json=payload, headers={**auth, IDEM_HEADER: too_long})
    assert rejected.status_code == 422, rejected.text
    body = rejected.json()
    assert body["code"] == 42201
    assert "128" in body["message"] and CJK_RE.search(body["message"])
    field_errors = body.get("fieldErrors") or {}
    assert set(field_errors) & {"Idempotency-Key", "idempotency_key"}
    assert any("128" in message for message in field_errors.values())
    assert body["request_id"]
    assert _count(db, MortgageOrder) == 0
    assert _count(db, IdempotencyRecord, idem_key=too_long) == 0

    exact = "k" * 128
    first = client.post(ORDERS_API, json=payload, headers={**auth, IDEM_HEADER: exact})
    assert first.status_code == 201, first.text
    replay = client.post(ORDERS_API, json=payload, headers={**auth, IDEM_HEADER: exact})
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    assert _count(db, MortgageOrder) == 1


def test_overlong_key_is_ignored_outside_idempotent_paths(
    client: TestClient, finance_env: dict
) -> None:
    """财务收付款路径 >128 显式 422；非幂等适用路径（如批量垫付）不校验长度。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9106, advance=False, d0_offset=10)

    rejected = _payment(client, finance.id, today, amount="100.00", key="f" * 129)
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["code"] == 42201
    assert "128" in rejected.json()["message"]
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0
    assert _count(db, IdempotencyRecord, idem_key="f" * 129) == 0

    response = client.post(
        f"{FINANCE_ORDERS}/advance-subsidy",
        json={"mode": "mark", "ids": [finance.id]},
        headers={IDEM_HEADER: "k" * 129},
    )
    assert response.status_code == 200, response.text
    assert response.json()["changed_count"] == 1


def test_empty_key_is_treated_as_absent(client: TestClient, finance_env: dict) -> None:
    """空 key 仍按未携带处理：两次同额付款都真实执行。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9107, advance=False, d0_offset=10)

    first = _payment(client, finance.id, today, amount="100.00", key="")
    second = _payment(client, finance.id, today, amount="100.00", key="")
    assert first.status_code == 201, first.text
    assert second.status_code == 201, second.text
    assert second.json() != first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 2
    assert _count(db, IdempotencyRecord) == 0


# ---------- 3. 并发 / 历史记录 ----------


def test_in_flight_same_key_same_body_40934_and_different_body_40935(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    """占位处理中：同体 40934；不同体 40935；完成后仍按内容判定。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9108, advance=False, d0_offset=10)
    key = "inflight-body-check"
    entered = threading.Event()
    release = threading.Event()
    original = finance_service.create_payment

    def slow_create_payment(*args, **kwargs):
        entered.set()
        assert release.wait(timeout=10), "test did not release the first request"
        return original(*args, **kwargs)

    monkeypatch.setattr(finance_service, "create_payment", slow_create_payment)
    url = f"{FINANCE_ORDERS}/{finance.id}/payments"
    same = {"amount": "1000.00", "paid_date": today}
    different = {"amount": "1500.00", "paid_date": today}
    result: dict[str, Any] = {}

    def _first() -> None:
        try:
            result["first"] = client.post(url, data=same, headers={IDEM_HEADER: key})
        except Exception as exc:  # pragma: no cover - 失败时由断言暴露
            result["error"] = exc

    thread = threading.Thread(target=_first, daemon=True)
    thread.start()
    try:
        assert entered.wait(timeout=10), "first request did not reach payment handler"
        same_inflight = client.post(url, data=same, headers={IDEM_HEADER: key})
        assert same_inflight.status_code == 409, same_inflight.text
        assert same_inflight.json()["code"] == 40934
        assert same_inflight.json()["message"] == "请求处理中，请稍候再试"

        diff_inflight = client.post(url, data=different, headers={IDEM_HEADER: key})
        assert diff_inflight.status_code == 409, diff_inflight.text
        assert diff_inflight.json()["code"] == 40935
        assert "不同" in diff_inflight.json()["message"] and CJK_RE.search(
            diff_inflight.json()["message"]
        )
    finally:
        release.set()
        thread.join(timeout=15)
    assert not thread.is_alive()
    assert "error" not in result, repr(result.get("error"))
    first = result.get("first")
    assert first is not None
    assert first.status_code == 201, first.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1

    replay = client.post(url, data=same, headers={IDEM_HEADER: key})
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    conflict = client.post(url, data=different, headers={IDEM_HEADER: key})
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["code"] == 40935
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_live_request_past_ttl_keeps_lease_and_is_not_reexecuted(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    """处理中的旧请求即便超过租约 TTL，只要仍存活，同键重试不得回收占位并再次入账。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9112, advance=False, d0_offset=10)
    key = "live-lease-past-ttl"
    entered = threading.Event()
    release = threading.Event()
    original = finance_service.create_payment

    def slow_create_payment(*args, **kwargs):
        entered.set()
        assert release.wait(timeout=10), "test did not release the first request"
        return original(*args, **kwargs)

    monkeypatch.setattr(finance_service, "create_payment", slow_create_payment)
    monkeypatch.setattr(idempotency_module, "_IN_FLIGHT_TTL", timedelta(seconds=0))
    url = f"{FINANCE_ORDERS}/{finance.id}/payments"
    same = {"amount": "1000.00", "paid_date": today}
    different = {"amount": "1500.00", "paid_date": today}
    result: dict[str, Any] = {}

    def _first() -> None:
        try:
            result["first"] = client.post(url, data=same, headers={IDEM_HEADER: key})
        except Exception as exc:  # pragma: no cover - 失败时由断言暴露
            result["error"] = exc

    thread = threading.Thread(target=_first, daemon=True)
    thread.start()
    try:
        assert entered.wait(timeout=10), "first request did not reach payment handler"
        retry = client.post(url, data=same, headers={IDEM_HEADER: key})
        assert retry.status_code == 409, retry.text
        assert retry.json()["code"] == 40934
        changed = client.post(url, data=different, headers={IDEM_HEADER: key})
        assert changed.status_code == 409, changed.text
        assert changed.json()["code"] == 40935
    finally:
        release.set()
        thread.join(timeout=15)
    assert not thread.is_alive()
    assert "error" not in result, repr(result.get("error"))
    first = result.get("first")
    assert first is not None
    assert first.status_code == 201, first.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1

    replay = client.post(url, data=same, headers={IDEM_HEADER: key})
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_expired_orphan_placeholder_is_still_recoverable(
    client: TestClient, finance_env: dict
) -> None:
    """持锁进程崩溃后锁自动释放；超过 TTL 的无主占位仍可按原契约回收重试。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9114, advance=False, d0_offset=10)
    key = "expired-orphan-placeholder"
    token = client.cookies.get(settings.session_cookie_name)
    assert token
    db.add(
        IdempotencyRecord(
            token_hash=hash_session_token(token),
            method="POST",
            path=f"/api/v1/finance/orders/{finance.id}/payments",
            idem_key=key,
            request_hash="a" * 64,
            created_at=datetime.now(UTC) - timedelta(seconds=121),
        )
    )
    db.commit()

    response = _payment(client, finance.id, today, amount="100.00", key=key)
    assert response.status_code == 201, response.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_json_big_integer_does_not_500_before_validation(
    client: TestClient, order_env: dict, db: Session
) -> None:
    """5000 位整数会让 json.loads 抛普通 ValueError；指纹计算须降级，不能 500 或留占位。"""
    token = _bearer_login(client)
    key = "json-big-integer"
    response = client.post(
        ORDERS_API,
        content=b'{"x":' + b"9" * 5000 + b"}",
        headers={
            "Authorization": f"Bearer {token}",
            "content-type": "application/json",
            IDEM_HEADER: key,
        },
    )
    assert response.status_code in (400, 422), response.text
    assert response.json()["code"] != 0
    assert _count(db, IdempotencyRecord, idem_key=key) == 0
    assert _count(db, MortgageOrder) == 0


def test_unicode_digit_path_does_not_break_idempotency_lookup(client: TestClient) -> None:
    """URL 路径里的 Unicode 数字（如 ²）不能被 int() 归一，否则键匹配前就 500。"""
    response = client.post(
        "/api/v1/orders/%C2%B2",
        content=b"{}",
        headers={
            "Authorization": "Bearer fake-token",
            "content-type": "application/json",
            IDEM_HEADER: "unicode-digit-path",
        },
    )
    assert response.status_code in (404, 405), response.text
    assert response.json()["code"] in (40400, 40500)


def test_legacy_record_without_request_hash_is_not_replayed(
    client: TestClient, finance_env: dict
) -> None:
    """迁移 0028 前的旧记录没有 request_hash：fail-closed 409，不误回放也不重复入账。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9109, advance=False, d0_offset=10)
    key = "legacy-no-hash"
    token = client.cookies.get(settings.session_cookie_name)
    assert token
    db.add(
        IdempotencyRecord(
            token_hash=hash_session_token(token),
            method="POST",
            path=f"/api/v1/finance/orders/{finance.id}/payments",
            idem_key=key,
            status_code=201,
            response_body={"legacy": True},
        )
    )
    db.commit()

    response = _payment(client, finance.id, today, amount="100.00", key=key)
    assert response.status_code == 409, response.text
    body = response.json()
    assert body["code"] == 40935
    assert CJK_RE.search(body["message"])
    assert "legacy" not in response.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0


# ---------- 4. 413 / 404 / 405 错误契约 ----------


def test_payload_too_large_by_content_length_returns_chinese_json(
    small_limit_client: TestClient, finance_env: dict
) -> None:
    """Content-Length 预判：413 中文 JSON + request_id + 安全头；幂等路径不留占位。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9110, advance=False, d0_offset=10)
    key = "oversize-content-length"
    response = small_limit_client.post(
        f"{FINANCE_ORDERS}/{finance.id}/payments",
        data={"amount": "1000.00", "paid_date": today, "remark": "测试" * 40},
        headers={"authorization": "Bearer fake-token", IDEM_HEADER: key},
    )
    assert response.status_code == 413, response.text
    assert response.headers["content-type"].startswith("application/json")
    body = response.json()
    assert body["code"] == 41300
    assert body["message"] == "请求体过大"
    assert body["request_id"]
    assert body["request_id"] == response.headers["x-request-id"]
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0
    assert _count(db, IdempotencyRecord, idem_key=key) == 0


def test_payload_too_large_by_streaming_returns_chinese_json(
    small_limit_client: TestClient,
) -> None:
    """无 Content-Length 的分块流式读取超限同样 413 中文 JSON（非纯文本英文）。"""

    def chunks():
        yield b'{"account":"admin",'
        yield b'"password":"' + b"x" * 100 + b'"}'

    response = small_limit_client.post(
        LOGIN_API,
        content=chunks(),
        headers={"content-type": "application/json"},
    )
    assert response.status_code == 413, response.text
    assert response.headers["content-type"].startswith("application/json")
    body = response.json()
    assert body["code"] == 41300
    assert body["message"] == "请求体过大"
    assert body["request_id"] == response.headers["x-request-id"]
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "Content Too Large" not in response.text


def test_streamed_oversize_on_idempotent_path_leaves_no_placeholder(
    small_limit_client: TestClient, finance_env: dict
) -> None:
    """幂等路径上的分块超限请求同样 413 中文 JSON，且不落业务数据/幂等占位。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9111, advance=False, d0_offset=10)
    key = "oversize-streamed-idem"

    def chunks():
        yield b"amount=1000.00&paid_date="
        yield today.encode()
        yield b"&remark=" + b"x" * 120

    response = small_limit_client.post(
        f"{FINANCE_ORDERS}/{finance.id}/payments",
        content=chunks(),
        headers={
            "content-type": "application/x-www-form-urlencoded",
            "authorization": "Bearer fake-token",
            IDEM_HEADER: key,
        },
    )
    assert response.status_code == 413, response.text
    body = response.json()
    assert body["code"] == 41300 and body["message"] == "请求体过大"
    assert body["request_id"] == response.headers["x-request-id"]
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0
    assert _count(db, IdempotencyRecord, idem_key=key) == 0


def test_cors_headers_cover_direct_errors_and_preflight(
    small_limit_client: TestClient,
    client: TestClient,
    finance_env: dict,
) -> None:
    """CORS 必须位于 BodyLimit/CSRF/Idempotency 外层：413、409 与预检都带允许来源头。"""
    origin = settings.cors_origins[0]
    too_large = small_limit_client.post(
        LOGIN_API,
        json={"account": "admin", "password": "x" * 200},
        headers={"origin": origin},
    )
    assert too_large.status_code == 413, too_large.text
    assert too_large.headers.get("access-control-allow-origin") == origin

    preflight = small_limit_client.options(
        LOGIN_API,
        headers={
            "origin": origin,
            "access-control-request-method": "POST",
            "access-control-request-headers": "content-type",
        },
    )
    assert preflight.status_code == 200, preflight.text
    assert preflight.headers.get("access-control-allow-origin") == origin

    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=9113, advance=False, d0_offset=10)
    key = "cors-idempotency-conflict"
    url = f"{FINANCE_ORDERS}/{finance.id}/payments"
    first = client.post(
        url,
        data={"amount": "100.00", "paid_date": today},
        headers={IDEM_HEADER: key, "origin": origin},
    )
    assert first.status_code == 201, first.text
    conflict = client.post(
        url,
        data={"amount": "200.00", "paid_date": today},
        headers={IDEM_HEADER: key, "origin": origin},
    )
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["code"] == 40935
    assert conflict.headers.get("access-control-allow-origin") == origin


def test_not_found_and_method_not_allowed_are_chinese_with_allow(client: TestClient) -> None:
    missing = client.get("/api/v1/not-exists-review5")
    assert missing.status_code == 404
    missing_body = missing.json()
    assert missing_body["code"] == 40400
    assert missing_body["message"] == "接口不存在"
    assert missing_body["request_id"] == missing.headers["x-request-id"]

    wrong_method = client.delete("/api/v1/health")
    assert wrong_method.status_code == 405
    wrong_body = wrong_method.json()
    assert wrong_body["code"] == 40500
    assert wrong_body["message"] == "请求方法不被支持"
    assert wrong_body["request_id"] == wrong_method.headers["x-request-id"]
    assert "GET" in wrong_method.headers["allow"]


def test_middleware_order_and_default_body_limit_snapshot() -> None:
    """上限在 create_app 时按 settings.order_attachment_max_bytes * 2 快照；顺序固定。"""
    from starlette.middleware.cors import CORSMiddleware

    from app.core.body_limit import BodyLimitMiddleware
    from app.core.idempotency import IdempotencyMiddleware
    from app.core.middleware import (
        CSRFOriginMiddleware,
        RequestContextMiddleware,
        SecurityHeadersMiddleware,
    )
    from app.main import app as main_app

    classes = [middleware.cls for middleware in main_app.user_middleware]
    assert classes == [
        RequestContextMiddleware,
        SecurityHeadersMiddleware,
        CORSMiddleware,
        CSRFOriginMiddleware,
        BodyLimitMiddleware,
        IdempotencyMiddleware,
    ]
    body_limit_entry = main_app.user_middleware[4]
    assert body_limit_entry.kwargs["max_body_size"] == settings.order_attachment_max_bytes * 2
    # 不交给 Starlette 默认 RequestBodyLimitMiddleware（英文纯文本且绕过用户中间件）。
    assert main_app.max_body_size is None
