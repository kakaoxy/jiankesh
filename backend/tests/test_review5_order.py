"""2026-12-17 迭代后审查回归（订单域）：已签单销售资料不得破坏合同价不变量。

测试数据全部为既有测试夹具的假数据。
"""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy import update
from sqlalchemy.orm import Session
from test_orders import (
    ORDERS,
    ORIGIN,
    _approval_payload,
    _create_order,
    _signed_order,
    order_env,
)

from app.models import MortgageOrder

_ORDER_ENV_FIXTURE = order_env


def _sales_fields_url(order_id: int) -> str:
    return f"{ORDERS}/{order_id}/sales-fields"


def _stored_contract_amount(db: Session, order_id: int) -> Decimal | None:
    db.expire_all()
    row = db.get(MortgageOrder, order_id)
    assert row is not None
    return row.contract_amount


def test_unsigned_order_sales_fields_still_allows_contract_clear(
    client, order_env, db: Session
) -> None:
    """032 §5.4：未签单订单合同价选填，仍允许清空为 null / 置 0。"""
    order = _create_order(client)
    assert order["order_no"] is None
    url = _sales_fields_url(order["id"])

    cleared = client.patch(url, json={"contract_amount": None}, headers=ORIGIN)
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["contract_amount"] is None
    assert _stored_contract_amount(db, order["id"]) is None

    zeroed = client.patch(url, json={"contract_amount": "0"}, headers=ORIGIN)
    assert zeroed.status_code == 200, zeroed.text
    assert Decimal(zeroed.json()["contract_amount"]) == Decimal("0.00")
    assert _stored_contract_amount(db, order["id"]) == Decimal("0.00")

    # 填了值仍按既有口径校验：>0 且贷款总额不得大于合同价。
    below_loan = client.patch(url, json={"contract_amount": "1000000.00"}, headers=ORIGIN)
    assert below_loan.status_code == 422, below_loan.text
    assert below_loan.json()["fieldErrors"]["loan_amount"] == "按揭金额不能大于合同价"
    assert _stored_contract_amount(db, order["id"]) == Decimal("0.00")


def test_signed_order_rejects_null_or_zero_contract_amount(client, order_env, db: Session) -> None:
    """已签单（order_no 非空）不得清空/置 0 合同价；42232 与签单确认合同价口径一致。"""
    signed = _signed_order(client, order_env)
    assert signed["order_no"] is not None
    assert Decimal(signed["contract_amount"]) == Decimal("3000000.00")
    url = _sales_fields_url(signed["id"])

    for payload in (
        {"contract_amount": None},
        {"contract_amount": "0"},
        {"contract_amount": "0.00"},
    ):
        response = client.patch(url, json=payload, headers=ORIGIN)
        assert response.status_code == 422, response.text
        body = response.json()
        assert body["code"] == 42232
        assert body["message"] == "合同价必须大于 0"
        assert body["fieldErrors"]["contract_amount"] == "合同价必须大于 0"
        assert _stored_contract_amount(db, signed["id"]) == Decimal("3000000.00")

    # 不改合同价的局部保存不受影响。
    unchanged = client.patch(url, json={"multi_child": True}, headers=ORIGIN)
    assert unchanged.status_code == 200, unchanged.text
    assert _stored_contract_amount(db, signed["id"]) == Decimal("3000000.00")

    # 清空被拒后，审批金额超过合同价仍按 42241 拦截，审批口径未被绕过。
    approval = client.post(
        f"{ORDERS}/{signed['id']}/approval",
        json=_approval_payload(approval_amount="3000000.01"),
        headers=ORIGIN,
    )
    assert approval.status_code == 422, approval.text
    approval_body = approval.json()
    assert approval_body["code"] == 42241
    assert approval_body["fieldErrors"]["approval_amount"] == "审批金额不能大于合同价"


def test_signed_order_rejects_contract_below_loan_amount(client, order_env, db: Session) -> None:
    """已签单合同价低于现有贷款总额：42234，保留 loan_amount 并补合同价字段定位。"""
    signed = _signed_order(client, order_env)  # 合同价 300 万，贷款 200 万
    url = _sales_fields_url(signed["id"])

    below = client.patch(url, json={"contract_amount": "1999999.99"}, headers=ORIGIN)
    assert below.status_code == 422, below.text
    body = below.json()
    assert body["code"] == 42234
    assert body["message"] == "按揭金额不能大于合同价"
    assert body["fieldErrors"]["loan_amount"] == "按揭金额不能大于合同价"
    assert body["fieldErrors"]["contract_amount"] == "按揭金额不能大于合同价"
    assert _stored_contract_amount(db, signed["id"]) == Decimal("3000000.00")

    # 合同价等于贷款总额属于合法修改。
    boundary = client.patch(url, json={"contract_amount": "2000000.00"}, headers=ORIGIN)
    assert boundary.status_code == 200, boundary.text
    assert Decimal(boundary.json()["contract_amount"]) == Decimal("2000000.00")
    assert _stored_contract_amount(db, signed["id"]) == Decimal("2000000.00")


def test_signed_order_rejects_contract_below_approval_amount(
    client, order_env, db: Session
) -> None:
    """已签单合同价低于已登记审批金额：42234 中文错误，字段错误定位合同价控件。"""
    signed = _signed_order(client, order_env)
    approved = client.post(
        f"{ORDERS}/{signed['id']}/approval",
        json=_approval_payload(approval_amount="2500000.00"),
        headers=ORIGIN,
    )
    assert approved.status_code == 200, approved.text
    url = _sales_fields_url(signed["id"])

    below = client.patch(url, json={"contract_amount": "2499999.99"}, headers=ORIGIN)
    assert below.status_code == 422, below.text
    body = below.json()
    assert body["code"] == 42234
    assert body["message"] == "审批金额不能大于合同价"
    assert body["fieldErrors"]["contract_amount"] == "审批金额不能大于合同价"
    assert body["fieldErrors"]["approval_amount"] == "审批金额不能大于合同价"
    assert _stored_contract_amount(db, signed["id"]) == Decimal("3000000.00")

    # 合法修改：等于审批金额、以及高于审批金额且大于 0 均仍可保存。
    at_approval = client.patch(url, json={"contract_amount": "2500000.00"}, headers=ORIGIN)
    assert at_approval.status_code == 200, at_approval.text
    assert Decimal(at_approval.json()["contract_amount"]) == Decimal("2500000.00")
    assert _stored_contract_amount(db, signed["id"]) == Decimal("2500000.00")

    higher = client.patch(url, json={"contract_amount": "3500000.00"}, headers=ORIGIN)
    assert higher.status_code == 200, higher.text
    assert Decimal(higher.json()["contract_amount"]) == Decimal("3500000.00")
    assert _stored_contract_amount(db, signed["id"]) == Decimal("3500000.00")


def test_resign_order_with_number_keeps_contract_guard(client, order_env, db: Session) -> None:
    """改派重签会保留 order_no 并回到 stage=sign：仍按已签单口径禁止清空合同价。"""
    signed = _signed_order(client, order_env)
    db.execute(update(MortgageOrder).where(MortgageOrder.id == signed["id"]).values(stage="sign"))
    db.commit()
    db.expire_all()
    row = db.get(MortgageOrder, signed["id"])
    assert row is not None and row.order_no is not None and row.stage == "sign"

    response = client.patch(
        _sales_fields_url(signed["id"]), json={"contract_amount": None}, headers=ORIGIN
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42232
    assert body["fieldErrors"]["contract_amount"] == "合同价必须大于 0"
    assert _stored_contract_amount(db, signed["id"]) == Decimal("3000000.00")
