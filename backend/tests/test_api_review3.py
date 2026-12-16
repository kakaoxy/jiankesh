"""第三轮迭代后审查回归：会话来源校验（Cookie+Bearer）与 multipart 错误契约。

测试数据全部为虚构；只使用独立测试库（conftest 默认 TEST_DATABASE_URL）。
"""

# ruff: noqa: F811

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    ORDERS,
    _audits,
    add_order,
    finance_env,
)

from app.models import FinanceOrder, FinancePayment


def test_csrf_cookie_plus_any_bearer_header_still_requires_same_origin(
    client: TestClient, finance_env: dict
) -> None:
    """会话 Cookie 存在时，伪造/任意 Bearer 头不能跳过来源校验。"""
    db: Session = finance_env["db"]
    _order, finance = add_order(db, finance_env, seq=711, disbursed=True)
    response = client.post(
        f"{ORDERS}/advance-subsidy",
        json={"mode": "mark", "ids": [finance.id]},
        headers={"origin": "http://evil.example", "authorization": "Bearer not-a-real-token"},
    )
    assert response.status_code == 403, response.text
    assert response.json()["code"] == 40301
    db.expire_all()
    assert db.get(FinanceOrder, finance.id).advance_subsidy is False
    assert _audits(db, "finance.advance_subsidy.update") == []


def test_malformed_multipart_uses_unified_chinese_error(
    client: TestClient, finance_env: dict
) -> None:
    """畸形 multipart 仍返回 400，但错误文案为中文且不泄露英文解析异常。"""
    db: Session = finance_env["db"]
    _order, finance = add_order(db, finance_env, seq=721, disbursed=True)
    response = client.post(
        f"{ORDERS}/{finance.id}/payments",
        content=b"this is not a valid multipart body",
        headers={"content-type": "multipart/form-data; boundary=broken"},
    )
    assert response.status_code == 400, response.text
    body = response.json()
    assert body["code"] == 40000
    assert body["message"] == "请求体格式不正确，请检查上传内容"
    assert "Invalid multipart" not in response.text
    assert list(db.scalars(select(FinancePayment))) == []
    assert _audits(db, "finance.payment.create") == []


def test_csrf_runs_before_idempotency_replay(client: TestClient, finance_env: dict) -> None:
    """已成功的幂等键被跨站复用时仍须先 403，不能跳过来源校验直接回放响应。"""
    db: Session = finance_env["db"]
    today = finance_env["today"].isoformat()
    _order, finance = add_order(db, finance_env, seq=712, disbursed=True)
    url = f"{ORDERS}/{finance.id}/payments"
    data = {"amount": "100.00", "paid_date": today}
    headers = {"origin": "http://evil.example", "Idempotency-Key": "csrf-replay-key"}
    ok = client.post(url, data=data, headers={"Idempotency-Key": "csrf-replay-key"})
    assert ok.status_code == 201, ok.text

    cross_site = client.post(url, data=data, headers=headers)
    assert cross_site.status_code == 403, cross_site.text
    assert cross_site.json()["code"] == 40301
    assert len(list(db.scalars(select(FinancePayment)))) == 1
