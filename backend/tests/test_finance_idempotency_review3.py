"""财务收付款幂等回归（审查 D2）：PC 会话 Cookie 下 Idempotency-Key 只落库一次。

覆盖：
- Cookie 登录 + Origin + Idempotency-Key：payments / receipts 同键连续两次仅落 1 条
  收付款、结算项与审计，第二次回放 201 同响应体；
- 不同键、余额足够时可连续登记两笔部分付款；
- 同键换路径/换订单各自独立，不串响应；
- 无 key 保持原行为（每次真实执行）；失败响应（422 超付 / CSRF 403）清理占位，
  同键修正后可正常执行；
- 同键并发：首个请求处理中时另一请求 409 40934，仅落库一次，完成后重放 201；
- 无 Cookie 时财务路径按原规则回退 Bearer（仍可幂等）。
"""

# ruff: noqa: F811

import threading
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker
from test_finance import (  # noqa: F401
    ADMIN_ACCOUNT,
    ADMIN_PASSWORD,
    LOGIN,
    ORDERS,
    ORIGIN,
    _audits,
    _count,
    add_order,
    finance_env,
)

import app.core.idempotency as idempotency_module
import app.services.finance as finance_service
from app.models import (
    FinancePayment,
    FinanceReceipt,
    FinanceReceivableSettlement,
    IdempotencyRecord,
)

IDEM_HEADER = "Idempotency-Key"


@pytest.fixture(autouse=True)
def _idempotency_test_env(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    """让幂等中间件只读写测试库，并补齐 0023 迁移中的唯一索引。

    conftest 用 `Base.metadata.create_all` 建表（不执行迁移），`idempotency_records`
    的唯一索引 `uq_idempotency_records_key` 只存在于迁移 0023；并发占位去重依赖该索引。
    中间件内的 `SessionLocal` 来自 `app.core.db`，这里统一绑定到 conftest 的测试引擎，
    避免未显式设置 DATABASE_URL 时误连开发库/共享库。
    """
    factory = sessionmaker(bind=db.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(idempotency_module, "SessionLocal", factory)
    db.execute(
        text(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_idempotency_records_key "
            "ON idempotency_records (token_hash, method, path, idem_key)"
        )
    )
    db.commit()


def _payment(client: TestClient, finance_id: int, today: str, amount: str, key: str | None = None):
    headers = {IDEM_HEADER: key} if key is not None else None
    return client.post(
        f"{ORDERS}/{finance_id}/payments",
        data={"amount": amount, "paid_date": today},
        headers=headers,
    )


def _receipt(
    client: TestClient,
    finance_id: int,
    today: str,
    item_keys: list[str] | None = None,
    key: str | None = None,
):
    headers = {IDEM_HEADER: key} if key is not None else None
    return client.post(
        f"{ORDERS}/{finance_id}/receipts",
        data={"item_keys": item_keys or ["company_pub"], "received_date": today},
        headers=headers,
    )


def _action_count(db: Session, action_code: str, finance_id: int) -> int:
    return sum(1 for audit in _audits(db, action_code) if audit.object_id == str(finance_id))


def _idem_rows(db: Session, key: str) -> list[IdempotencyRecord]:
    db.expire_all()
    return list(
        db.scalars(select(IdempotencyRecord).where(IdempotencyRecord.idem_key == key)).all()
    )


# ---------- 1. 同键回放：payments / receipts ----------


def test_cookie_payment_same_key_replays_201_and_writes_once(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=901, advance=False, d0_offset=10)
    key = "review3-pay-key-1"

    first = _payment(client, finance.id, today, "1000.00", key)
    assert first.status_code == 201, first.text
    replay = _payment(client, finance.id, today, "1000.00", key)
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()

    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1
    assert _action_count(db, "finance.payment.create", finance.id) == 1
    detail = client.get(f"{ORDERS}/{finance.id}").json()
    assert detail["payable_paid"] == "1000.00"
    assert detail["payable_out"] == "7225.00"
    assert len(detail["records"]) == 1


def test_cookie_receipt_same_key_replays_201_and_writes_once(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=902, advance=False, d0_offset=10)
    key = "{{SECRET_9iqv4ipq}}"

    first = _receipt(client, finance.id, today, ["company_pub"], key)
    assert first.status_code == 201, first.text
    replay = _receipt(client, finance.id, today, ["company_pub"], key)
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()

    assert _count(db, FinanceReceipt, finance_order_id=finance.id) == 1
    assert _count(db, FinanceReceivableSettlement, finance_order_id=finance.id) == 1
    assert _action_count(db, "finance.receipt.create", finance.id) == 1
    detail = client.get(f"{ORDERS}/{finance.id}").json()
    assert detail["receivable_paid"] == "4950.00"
    assert detail["receivable_out"] == "4850.00"
    assert len(detail["records"]) == 1


# ---------- 2. 不同键 / 同键跨路径与跨订单 ----------


def test_different_keys_allow_two_partial_payments(client: TestClient, finance_env: dict) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=903, advance=False, d0_offset=10)

    first = _payment(client, finance.id, today, "1000.00", "pay-part-a")
    second = _payment(client, finance.id, today, "1500.00", "pay-part-b")
    assert first.status_code == 201, first.text
    assert second.status_code == 201, second.text

    db.expire_all()
    rows = db.scalars(
        select(FinancePayment)
        .where(FinancePayment.finance_order_id == finance.id)
        .order_by(FinancePayment.id)
    ).all()
    assert [row.amount for row in rows] == [Decimal("1000.00"), Decimal("1500.00")]
    assert _action_count(db, "finance.payment.create", finance.id) == 2
    detail = client.get(f"{ORDERS}/{finance.id}").json()
    assert detail["payable_paid"] == "2500.00"
    assert detail["payable_out"] == "5725.00"
    # 同键再次请求仍回放各自首次响应，不重复落库
    assert _payment(client, finance.id, today, "1000.00", "pay-part-a").json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 2


def test_same_key_is_scoped_by_path_and_order(client: TestClient, finance_env: dict) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order1, finance1 = add_order(db, finance_env, seq=904, advance=False, d0_offset=10)
    _order2, finance2 = add_order(db, finance_env, seq=905, advance=False, d0_offset=10)
    key = "shared-key-across-paths"

    pay = _payment(client, finance1.id, today, "100.00", key)
    receipt = _receipt(client, finance1.id, today, ["company_pub"], key)
    pay_other = _payment(client, finance2.id, today, "200.00", key)
    assert pay.status_code == 201, pay.text
    assert receipt.status_code == 201, receipt.text
    assert pay_other.status_code == 201, pay_other.text

    assert _count(db, FinancePayment, finance_order_id=finance1.id) == 1
    assert _count(db, FinanceReceipt, finance_order_id=finance1.id) == 1
    assert _count(db, FinanceReceivableSettlement, finance_order_id=finance1.id) == 1
    assert _count(db, FinancePayment, finance_order_id=finance2.id) == 1
    # 各自重放自己的响应，不串路径/订单
    assert _payment(client, finance1.id, today, "100.00", key).json() == pay.json()
    assert _receipt(client, finance1.id, today, ["company_pub"], key).json() == receipt.json()
    assert _payment(client, finance2.id, today, "200.00", key).json() == pay_other.json()
    assert _count(db, FinancePayment, finance_order_id=finance1.id) == 1
    assert _count(db, FinancePayment, finance_order_id=finance2.id) == 1


# ---------- 3. 无 key 原行为 / 失败清理占位 / 无 Cookie 回退 Bearer ----------


def test_without_key_keeps_real_execution(client: TestClient, finance_env: dict) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=906, advance=False, d0_offset=10)

    first = _payment(client, finance.id, today, "100.00")
    second = _payment(client, finance.id, today, "100.00")
    assert first.status_code == 201, first.text
    assert second.status_code == 201, second.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 2
    assert _action_count(db, "finance.payment.create", finance.id) == 2
    assert client.get(f"{ORDERS}/{finance.id}").json()["payable_paid"] == "200.00"
    assert db.scalars(select(IdempotencyRecord)).all() == []


def test_failed_requests_clear_placeholder_so_same_key_can_retry(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=907, advance=False, d0_offset=10)
    key = "retry-after-failure"

    # 422 超付：占位必须清理，不能把失败响应当作成功结果回放
    over = _payment(client, finance.id, today, "999999.00", key)
    assert over.status_code == 422, over.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0
    assert _idem_rows(db, key) == []

    # 幂等中间件在 CSRF 之前执行：跨站 403 的占位同样清理
    evil = client.post(
        f"{ORDERS}/{finance.id}/payments",
        data={"amount": "100.00", "paid_date": today},
        headers={"origin": "http://evil.example", IDEM_HEADER: key},
    )
    assert evil.status_code == 403, evil.text
    assert evil.json()["code"] == 40301
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0
    assert _idem_rows(db, key) == []

    ok = _payment(client, finance.id, today, "100.00", key)
    assert ok.status_code == 201, ok.text
    replay = _payment(client, finance.id, today, "100.00", key)
    assert replay.status_code == 201, replay.text
    assert replay.json() == ok.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1
    assert _action_count(db, "finance.payment.create", finance.id) == 1
    rows = _idem_rows(db, key)
    assert len(rows) == 1
    assert rows[0].status_code == 201 and rows[0].response_body is not None


def test_finance_idempotency_without_cookie_falls_back_to_bearer(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=908, advance=False, d0_offset=10)
    login = client.post(
        LOGIN,
        json={"account": ADMIN_ACCOUNT, "password": ADMIN_PASSWORD},
        headers={**ORIGIN, "X-Client": "miniapp"},
    )
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    assert token
    client.cookies.clear()

    headers = {**ORIGIN, "Authorization": f"Bearer {token}", IDEM_HEADER: "pay-bearer-1"}
    url = f"{ORDERS}/{finance.id}/payments"
    data = {"amount": "100.00", "paid_date": today}
    first = client.post(url, data=data, headers=headers)
    replay = client.post(url, data=data, headers=headers)
    assert first.status_code == 201, first.text
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1
    assert _action_count(db, "finance.payment.create", finance.id) == 1


# ---------- 4. 同键并发：只执行一次 ----------


def test_same_key_concurrent_payment_executes_once(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=909, advance=False, d0_offset=10)
    key = "review3-concurrent-pay"
    entered = threading.Event()
    release = threading.Event()
    original = finance_service.create_payment

    def slow_create_payment(*args: Any, **kwargs: Any):
        # 放大“占位已提交、业务尚未完成”的窗口，让第二个同键请求稳定命中 in-flight。
        entered.set()
        assert release.wait(timeout=10), "test did not release the first request"
        return original(*args, **kwargs)

    monkeypatch.setattr(finance_service, "create_payment", slow_create_payment)
    url = f"{ORDERS}/{finance.id}/payments"
    data = {"amount": "1000.00", "paid_date": today}
    headers = {IDEM_HEADER: key}
    result: dict[str, Any] = {}

    def _first() -> None:
        try:
            result["first"] = client.post(url, data=data, headers=headers)
        except Exception as exc:  # pragma: no cover - 失败时由断言暴露
            result["error"] = exc

    thread = threading.Thread(target=_first, daemon=True)
    thread.start()
    try:
        assert entered.wait(timeout=10), "first request did not reach payment handler"
        second = client.post(url, data=data, headers=headers)
        assert second.status_code == 409, second.text
        assert second.json()["code"] == 40934
        assert second.json()["message"] == "请求处理中，请稍候再试"
    finally:
        release.set()
        thread.join(timeout=15)
    assert not thread.is_alive()
    assert "error" not in result, repr(result.get("error"))
    first = result.get("first")
    assert first is not None
    assert first.status_code == 201, first.text

    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1
    assert _action_count(db, "finance.payment.create", finance.id) == 1
    replay = client.post(url, data=data, headers=headers)
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1
    assert _action_count(db, "finance.payment.create", finance.id) == 1
