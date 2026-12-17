"""2026-12-17 迭代后审查回归（财务域）：幂等/认证/并发锁/机构归属/提醒校验。"""

# ruff: noqa: F811

import threading
import time
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session, sessionmaker
from test_finance import (  # noqa: F401
    FINANCE,
    ORDERS,
    ORIGIN,
    _audits,
    _count,
    add_order,
    finance_env,
)

import app.core.idempotency as idempotency_module
import app.services.finance.writes as finance_writes
from app.core.config import settings
from app.core.errors import AppError
from app.core.security import hash_session_token
from app.models import (
    FinanceOrder,
    FinancePayment,
    IdempotencyRecord,
    MortgageOrder,
    RolePermission,
)

IDEM_HEADER = "Idempotency-Key"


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
    amount: str,
    key: str | None = None,
    *,
    path_id: str | None = None,
):
    headers = {IDEM_HEADER: key} if key is not None else None
    return client.post(
        f"{ORDERS}/{path_id or finance_id}/payments",
        data={"amount": amount, "paid_date": today},
        headers=headers,
    )


def test_response_build_failure_rolls_back_and_retry_writes_once(
    client: TestClient, finance_env: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    """H1：commit 前组装响应；组装失败回滚（0 笔），同键重试仅落 1 笔。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=1901, advance=False, d0_offset=10)
    original = finance_writes.get_order_detail
    calls = {"count": 0}

    def flaky(*args, **kwargs):
        calls["count"] += 1
        if calls["count"] == 1:
            raise AppError("模拟响应组装失败", code=50000, status_code=500)
        return original(*args, **kwargs)

    monkeypatch.setattr(finance_writes, "get_order_detail", flaky)
    key = "review4-commit-window-key"
    first = _payment(client, finance.id, today, "1000.00", key)
    assert first.status_code == 500, first.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0
    retry = _payment(client, finance.id, today, "1000.00", key)
    assert retry.status_code == 201, retry.text
    assert retry.json()["payable_paid"] == "1000.00"
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_leading_zero_path_reuses_same_idempotency_room(
    client: TestClient, finance_env: dict
) -> None:
    """M1：`/orders/0{id}/payments` 与 `/orders/{id}/payments` 必须共享同一幂等记录。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=1902, advance=False, d0_offset=10)
    key = "review4-leading-zero-key"
    first = _payment(client, finance.id, today, "1000.00", key)
    assert first.status_code == 201, first.text
    replay = _payment(client, finance.id, today, "1000.00", key, path_id=f"0{finance.id}")
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_replay_after_logout_is_rejected(client: TestClient, finance_env: dict) -> None:
    """M3：退出登录后旧 Cookie + 同键回放必须 401，不得返回缓存 201 详情。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=1903, advance=False, d0_offset=10)
    key = "review4-logout-replay-key"
    first = _payment(client, finance.id, today, "1000.00", key)
    assert first.status_code == 201, first.text
    saved_cookies = dict(client.cookies.items())

    logout = client.post("/api/v1/auth/logout", headers=ORIGIN)
    assert logout.status_code == 200, logout.text
    for name, value in saved_cookies.items():
        client.cookies.set(name, value)
    replay = _payment(client, finance.id, today, "1000.00", key)
    assert replay.status_code == 401, replay.text
    assert "测试客户" not in replay.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_replay_after_permission_revoked_is_rejected(client: TestClient, finance_env: dict) -> None:
    """M3：撤销 finance.order.view 后同键回放必须 403。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=1904, advance=False, d0_offset=10)
    key = "review4-revoke-replay-key"
    first = _payment(client, finance.id, today, "1000.00", key)
    assert first.status_code == 201, first.text
    db.execute(
        delete(RolePermission).where(
            RolePermission.role_id == 1,
            RolePermission.permission_key == "finance.order.view",
        )
    )
    db.commit()
    replay = _payment(client, finance.id, today, "1000.00", key)
    assert replay.status_code == 403, replay.text
    assert replay.json()["code"] == 40301
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_stale_in_flight_placeholder_is_recovered(client: TestClient, finance_env: dict) -> None:
    """M2：崩溃遗留的过期 in-flight 占位不再永久 409，超过租约后同键可重新执行。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=1905, advance=False, d0_offset=10)
    key = "review4-stale-placeholder-key"
    token = client.cookies.get(settings.session_cookie_name)
    assert token
    db.add(
        IdempotencyRecord(
            token_hash=hash_session_token(token),
            method="POST",
            path=f"/api/v1/finance/orders/{finance.id}/payments",
            idem_key=key,
            created_at=datetime.now(UTC) - timedelta(minutes=10),
        )
    )
    db.commit()
    response = _payment(client, finance.id, today, "1000.00", key)
    assert response.status_code == 201, response.text
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 1


def test_cancel_holding_lock_blocks_advance_subsidy(client: TestClient, finance_env: dict) -> None:
    """M4：取消事务持父订单行锁时，垫付标记必须等待并在取消后 404，不留已取消+已标记。"""
    db: Session = finance_env["db"]
    order, finance = add_order(db, finance_env, seq=1906, disbursed=False)
    order.stage = "sign"
    order.approval_result = "pending"
    order.approval_date = None
    db.commit()

    other = Session(bind=db.get_bind(), autoflush=False, expire_on_commit=False)
    result: dict[str, object] = {}
    try:
        locked = other.scalar(
            select(MortgageOrder).where(MortgageOrder.id == order.id).with_for_update()
        )
        assert locked is not None
        locked.stage = "cancelled"
        locked.cancelled_at = datetime.now(UTC)
        locked.cancel_reason = "审查四号并发取消"
        other.flush()

        def call() -> None:
            result["response"] = client.post(
                f"{FINANCE}/orders/advance-subsidy",
                json={"mode": "mark", "ids": [finance.id]},
            )

        worker = threading.Thread(target=call)
        worker.start()
        time.sleep(0.5)
        other.commit()
        worker.join(timeout=10)
    finally:
        other.close()

    response = result.get("response")
    assert response is not None, "财务请求未返回"
    assert response.status_code == 404, response.text  # type: ignore[union-attr]
    db.expire_all()
    order_after = db.get(MortgageOrder, order.id)
    finance_after = db.get(FinanceOrder, finance.id)
    assert order_after is not None and order_after.stage == "cancelled"
    assert finance_after is not None and finance_after.advance_subsidy is False
    assert [
        audit
        for audit in _audits(db, "finance.advance_subsidy.update")
        if audit.object_id == str(finance.id)
    ] == []


def test_unregistered_institution_drops_dangling_bank_id(
    client: TestClient, finance_env: dict
) -> None:
    """M5：无 branch 行且无名称快照 -> 未登记机构，bank_id/bank_name 均为 None。"""
    db: Session = finance_env["db"]
    order, finance = add_order(db, finance_env, seq=1907, d0_offset=10)
    assert order.bank_id is not None
    order.bank_branch_id = None
    order.bank_full_name = None
    order.bank_branch_name = None
    order.bank_short_name = None
    db.commit()

    listing = client.get(ORDERS).json()
    item = next(row for row in listing["items"] if row["id"] == finance.id)
    assert item["institution_name"] == "未登记机构"
    assert item["bank_id"] is None and item["bank_name"] is None
    assert listing["bank_options"] == []
    detail = client.get(f"{ORDERS}/{finance.id}").json()
    assert detail["bank_id"] is None and detail["bank_name"] is None
    # 用原真实 bank_id 过滤不应命中未登记机构的单。
    filtered = client.get(ORDERS, params={"bank_id": order.bank_id}).json()
    assert filtered["total"] == 0
