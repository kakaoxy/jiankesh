"""第三轮迭代后审查回归：已取消订单财务口径、导出 ids 与回款 key 去重。

测试数据全部为虚构；只使用独立测试库（conftest 默认 TEST_DATABASE_URL）。
"""

# ruff: noqa: F811

import io
from datetime import date

from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    FINANCE,
    ORDERS,
    _audits,
    add_order,
    finance_env,
)

from app.models import FinanceOrder, FinancePayment, FinanceReceipt
from app.services.finance.writes import _clean_item_keys


def test_cancelled_order_is_excluded_from_finance_reads_and_writes(
    client: TestClient, finance_env: dict
) -> None:
    """改派回 sign 后取消的订单：保留 FinanceOrder 行但不进入任何财务口径。"""
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    cancelled_order, cancelled = add_order(db, finance_env, seq=701, disbursed=False)
    _active_order, active = add_order(db, finance_env, seq=702, disbursed=False)
    # 模拟「签单 → 改派通过回 sign → 取消」后的持久化状态。
    cancelled_order.stage = "cancelled"
    cancelled_order.policy_snapshot = None
    db.commit()

    listing = client.get(ORDERS).json()
    assert listing["total_orders"] == 1
    assert [item["id"] for item in listing["items"]] == [active.id]
    assert listing["stats"]["pending_count"] == 1
    assert listing["tabs"][0]["count"] == 1
    assert client.get(f"{ORDERS}/selectable-ids").json() == {"ids": [active.id], "count": 1}

    # 详情、详情导出与写操作统一按「不存在」处理。
    for path in (f"{ORDERS}/{cancelled.id}", f"{ORDERS}/{cancelled.id}/export"):
        denied = client.get(path)
        assert denied.status_code == 404, denied.text
        assert denied.json()["code"] == 40401
    mark = client.post(f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": [cancelled.id]})
    assert mark.status_code == 404 and mark.json()["code"] == 40401
    mixed = client.post(
        f"{ORDERS}/advance-subsidy", json={"mode": "mark", "ids": [active.id, cancelled.id]}
    )
    assert mixed.status_code == 404 and mixed.json()["code"] == 40401
    db.expire_all()
    assert db.get(FinanceOrder, active.id).advance_subsidy is False
    assert db.get(FinanceOrder, cancelled.id).advance_subsidy is False
    assert db.get(FinanceOrder, cancelled.id) is not None  # 行保留供审计追溯

    # 收款/付款写接口同样 404，且无业务副作用。
    payment = client.post(
        f"{ORDERS}/{cancelled.id}/payments",
        data={"amount": "100.00", "paid_date": today.isoformat()},
    )
    receipt = client.post(
        f"{ORDERS}/{cancelled.id}/receipts",
        data={"item_keys": ["company_pub"], "received_date": today.isoformat()},
    )
    assert payment.status_code == 404 and receipt.status_code == 404
    assert _audits(db, "finance.payment.create") == []
    assert _audits(db, "finance.receipt.create") == []
    assert list(db.scalars(select(FinancePayment))) == []
    assert list(db.scalars(select(FinanceReceipt))) == []

    # 导出仅一行有效待放款订单，不出现已取消单。
    exported = client.get(f"{ORDERS}/export")
    assert exported.status_code == 200, exported.text
    sheet = load_workbook(io.BytesIO(exported.content))["财务订单"]
    assert sheet.max_row == 3
    assert sheet["A3"].value == active.order_no

    # 银行/员工结算只统计有效单；提醒与规则不因取消单产生额外机构或金额。
    employees = client.get(f"{FINANCE}/settlements/employees").json()
    assert employees["stats"]["employee_count"] == 1
    assert employees["groups"][0]["pending_order_count"] == 1
    bank = client.get(f"{FINANCE}/settlements/bank").json()
    assert bank["stats"]["pending_count"] == 1
    assert bank["groups"][0]["pending_order_count"] == 1
    reminders = client.get(f"{FINANCE}/reminders").json()
    assert reminders["stats"]["total_count"] == 0
    assert client.get(f"{FINANCE}/reminders/summary").json()["reminder_count"] == 0


def test_export_selected_ids_rejects_unicode_digits(client: TestClient, finance_env: dict) -> None:
    """导出 ids 只接受 ASCII 正整数；'1٢' 不得被 int() 静默解析为 12。"""
    db: Session = finance_env["db"]
    add_order(db, finance_env, seq=731, disbursed=False)
    response = client.get(f"{ORDERS}/export", params={"scope": "selected", "ids": "1٢"})
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42254
    assert body["fieldErrors"]["ids"] == "导出订单参数不正确"


def test_clean_item_keys_is_order_preserving_and_deduplicates() -> None:
    assert _clean_item_keys([" company_pub ", "", "stage", "company_pub", "  "]) == [
        "company_pub",
        "stage",
    ]
