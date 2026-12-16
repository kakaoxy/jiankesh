"""财务订单写入/导出/提醒规则二次审查回归（fin-api-writes；仅新增文件，不改既有测试）。

覆盖（每条对应修复前可复现缺陷）：
- 付款金额不再删除逗号/空格静默改写：非法分组/内部空格 → 422 fieldErrors.amount；
  规范千分位（逗号或空格分组）仍按字面值提交
- 备注含 NUL（PostgreSQL text 不接受）→ 422 fieldErrors.remark，不再 flush 抛 DataError
  变 500，且无残留文件/记录
- 导出清除 XML 1.0 禁止的 U+FFFE/U+FFFF 非字符，生成的 xlsx 可被 openpyxl 正常解析
  （不再 200 返回坏文件）
"""

# ruff: noqa: F811

import io
from datetime import date
from decimal import Decimal

from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_finance import (  # noqa: F401
    ORDERS,
    _audits,
    _count,
    add_order,
    finance_env,
)

from app.models import (
    FinancePayment,
    FinanceReceipt,
    FinanceReceivableSettlement,
)

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
MSG_AMOUNT_FORMAT = "请输入正确的积分数值（最多两位小数）"
MSG_REMARK_INVALID = "备注包含不支持的字符"


# ---------- 1. 付款金额：禁止删除逗号/空格把非法格式静默改成另一金额 ----------


def test_review2_payment_amount_rejects_malformed_separators(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    today: date = finance_env["today"]
    _order, finance = add_order(db, finance_env, seq=401, advance=False, d0_offset=10)
    before = client.get(f"{ORDERS}/{finance.id}").json()

    malformed = (
        "1,2,3",
        "1 2 3",
        "1 0 0",
        "1,23",
        "12,34",
        "1,000,0",
        "1 ,000",
        "1,000 .00",
        "1,000,000.0.1",
        "1,000.000",
        "1.2,3",
        "1,000,00",
        "1234,567",
        "1,000 000.00",
        "1 000,000.00",
        "1  000.00",
        "+100.00",
    )
    for raw in malformed:
        resp = client.post(
            f"{ORDERS}/{finance.id}/payments",
            data={"amount": raw, "paid_date": today.isoformat()},
        )
        assert resp.status_code == 422, (raw, resp.text)
        body = resp.json()
        assert body["code"] == 42253, (raw, body)
        assert body["message"] == MSG_AMOUNT_FORMAT, (raw, body)
        assert body["fieldErrors"]["amount"] == MSG_AMOUNT_FORMAT, (raw, body)
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0
    assert _audits(db, "finance.payment.create") == []
    assert client.get(f"{ORDERS}/{finance.id}").json() == before

    # 规范千分位（`,` 或单个空格分组）仍按字面值入账：收紧不得误拒合法输入。
    for raw, expected_paid in (("1,000.50", "1000.50"), ("1 000.50", "2001.00")):
        ok = client.post(
            f"{ORDERS}/{finance.id}/payments",
            data={"amount": raw, "paid_date": today.isoformat()},
        )
        assert ok.status_code == 201, (raw, ok.text)
        assert ok.json()["payable_paid"] == expected_paid
    db.expire_all()
    payments = db.scalars(
        select(FinancePayment).where(FinancePayment.finance_order_id == finance.id)
    ).all()
    assert [payment.amount for payment in payments] == [Decimal("1000.50"), Decimal("1000.50")]
    assert len(_audits(db, "finance.payment.create")) == 2


# ---------- 2. 备注 NUL：显式 422，不得落库时 DataError → 500 / 残留文件 ----------


def test_review2_nul_remark_returns_422_without_side_effects(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    tmp_path = finance_env["tmp_path"]
    today: date = finance_env["today"]
    _order, finance = add_order(db, finance_env, seq=411, advance=False, d0_offset=10)
    nasty = "异常\x00备注"
    payment = client.post(
        f"{ORDERS}/{finance.id}/payments",
        data={"amount": "100.00", "paid_date": today.isoformat(), "remark": nasty},
        files={"voucher": ("付款回单.png", PNG_BYTES, "image/png")},
    )
    receipt = client.post(
        f"{ORDERS}/{finance.id}/receipts",
        data={
            "item_keys": ["company_pub"],
            "received_date": today.isoformat(),
            "remark": nasty,
        },
        files={"voucher": ("到账凭证.png", PNG_BYTES, "image/png")},
    )
    for resp in (payment, receipt):
        assert resp.status_code == 422, resp.text
        body = resp.json()
        assert body["code"] == 42253
        assert body["message"] == MSG_REMARK_INVALID
        assert body["fieldErrors"]["remark"] == MSG_REMARK_INVALID
    assert _count(db, FinancePayment, finance_order_id=finance.id) == 0
    assert _count(db, FinanceReceipt, finance_order_id=finance.id) == 0
    assert _count(db, FinanceReceivableSettlement, finance_order_id=finance.id) == 0
    assert _audits(db, "finance.payment.create") == []
    assert _audits(db, "finance.receipt.create") == []
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []


# ---------- 3. 导出：清除 U+FFFE/U+FFFF，避免 200 返回无法解析的 xlsx ----------


def test_review2_export_strips_xml_noncharacters_and_keeps_xlsx_readable(
    client: TestClient, finance_env: dict
) -> None:
    db: Session = finance_env["db"]
    _order, finance = add_order(
        db,
        finance_env,
        seq=421,
        advance=False,
        d0_offset=10,
        customer_name="测试\ufffe客户",
        cost_amount="10.00",
        cost_note="成本\uffff备注",
    )
    for path in (f"{ORDERS}/{finance.id}/export", f"{ORDERS}/export"):
        resp = client.get(path)
        assert resp.status_code == 200, resp.text
        # 修复前：openpyxl 能写出 ZIP 但 XML 含非字符，load_workbook 抛 ParseError。
        sheet = load_workbook(io.BytesIO(resp.content))["财务订单"]
        assert sheet["C3"].value == "测试客户"
        assert sheet["C3"].data_type == "s"
        assert sheet["U3"].value == "成本备注"
        assert sheet["U3"].data_type == "s"
    assert len(_audits(db, "finance.order.export")) == 2
