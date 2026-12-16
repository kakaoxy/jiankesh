"""044 取消员工端对公补贴：审查补充回归。

覆盖既有用例未触及的兼容边界：
- 已废止字段 sub_rate / sales_pub_subsidy 在平铺、档位、签单请求中均 422 且字段可定位；
- 旧库仍带 sub_rate 的平铺/档位政策行：接口不下发，新签单不使用、不写入快照，旧行保留归档值；
- 基于旧政策行发布新版：新版不继承 sub_rate；
- 历史已签单补贴订单：只读字段与文案保留，放款按放款商贷额沿用原补贴率（含阶段/特别/组合贷）。
"""
# ruff: noqa: F811

from decimal import Decimal

from bank_fixtures import bank_env, grant_bank_permissions  # noqa: F401
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_orders import (  # noqa: F401
    ORDERS,
    ORIGIN,
    TODAY,
    _approval_payload,
    _create_order,
    _dispatch,
    _sign_payload,
    order_env,
)

from app.models import BankPolicyRateTier, BankPolicyVersion, MortgageOrder

BRANCHES = "/api/v1/banks/branches"
ROSTER = "/api/v1/banks/roster"
POLICY_VIEW = "/api/v1/banks/policy-view"


def _flat_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "pub_rate": "6.4",
        "pri_rate": "2.5",
        "effective_from": "2026-12-15",
        "change_note": "审查补充发布",
    }
    payload.update(overrides)
    return payload


def _tiers_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "rate_tiers": [
            {
                "min_amount": "0",
                "pub_rate": "5",
                "pri_rate": "6",
                "company_pub_rate": "5.5",
                "company_pri_rate": "6.5",
                "company_sub_rate": "1.1",
            },
            {
                "min_amount": "1000000",
                "pub_rate": "6",
                "pri_rate": "7",
                "company_pub_rate": "6.5",
                "company_pri_rate": "7.5",
                "company_sub_rate": "1.2",
            },
        ],
        "effective_from": "2026-12-15",
        "change_note": "审查补充档位",
    }
    payload.update(overrides)
    return payload


def _assert_no_sub_rate(value: object) -> None:
    """递归断言响应中不出现员工端 sub_rate 字段。"""
    if isinstance(value, dict):
        assert "sub_rate" not in value
        for child in value.values():
            _assert_no_sub_rate(child)
    elif isinstance(value, list):
        for child in value:
            _assert_no_sub_rate(child)


def _version_nos(client: TestClient, branch_id: int) -> list[int]:
    response = client.get(f"{BRANCHES}/{branch_id}/policies")
    assert response.status_code == 200, response.text
    return [item["version_no"] for item in response.json()["items"]]


def test_retired_employee_subsidy_fields_are_rejected_with_field_errors(
    client: TestClient, bank_env: Session
) -> None:
    """平铺与档位请求携带 sub_rate 均 422，fieldErrors 可定位，且不生成新版本。"""
    flat = client.post(f"{BRANCHES}/2/policies", json=_flat_payload(sub_rate="1"))
    assert flat.status_code == 422, flat.text
    flat_body = flat.json()
    assert flat_body["code"] == 42201
    assert flat_body["fieldErrors"]["sub_rate"] == "不支持该字段"
    assert flat_body["message"]

    tiered = client.post(
        f"{BRANCHES}/2/policies",
        json=_tiers_payload(
            rate_tiers=[
                {
                    "min_amount": "0",
                    "pub_rate": "5",
                    "pri_rate": "6",
                    "company_pub_rate": "5.5",
                    "company_pri_rate": "6.5",
                    "company_sub_rate": "1.1",
                    "sub_rate": "1",
                }
            ]
        ),
    )
    assert tiered.status_code == 422, tiered.text
    tiered_body = tiered.json()
    assert tiered_body["code"] == 42201
    assert tiered_body["fieldErrors"]["sub_rate"] == "不支持该字段"
    assert any(
        item["loc"] == ["body", "rate_tiers", 0, "sub_rate"] for item in tiered_body["detail"]
    )

    assert _version_nos(client, 2) == [4, 3, 2, 1]


def test_legacy_policy_rows_are_hidden_and_new_publish_does_not_copy_sub_rate(
    client: TestClient, bank_env: Session
) -> None:
    """旧库政策行保留 sub_rate 归档值，但接口不下发；基于旧行发布新版不继承该列。"""
    old = bank_env.scalars(
        select(BankPolicyVersion).where(
            BankPolicyVersion.branch_id == 2, BankPolicyVersion.version_no == 4
        )
    ).one()
    old.sub_rate = Decimal("1.0")
    bank_env.commit()

    listing = client.get(f"{BRANCHES}/2/policies")
    assert listing.status_code == 200, listing.text
    _assert_no_sub_rate(listing.json())

    resolved = client.get(f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2026-12-01"})
    assert resolved.status_code == 200, resolved.text
    _assert_no_sub_rate(resolved.json())

    published = client.post(f"{BRANCHES}/2/policies", json=_flat_payload())
    assert published.status_code == 201, published.text
    body = published.json()
    assert body["version_no"] == 5
    _assert_no_sub_rate(body)

    stored_new = bank_env.get(BankPolicyVersion, body["id"])
    assert stored_new is not None
    assert stored_new.sub_rate is None
    bank_env.refresh(old)
    # 旧列仅作历史归档：发布新版不清理也不复制旧行的 sub_rate。
    assert old.sub_rate == Decimal("1.0")

    roster = client.get(ROSTER)
    assert roster.status_code == 200, roster.text
    _assert_no_sub_rate(roster.json())

    view = client.get(POLICY_VIEW)
    assert view.status_code == 200, view.text
    _assert_no_sub_rate(view.json())


def test_legacy_tier_sub_rate_archived_but_not_exposed(
    client: TestClient, bank_env: Session
) -> None:
    """旧档位行仍可能带 sub_rate；列表、解析、名册与员工政策视图均不下发。"""
    published = client.post(f"{BRANCHES}/2/policies", json=_tiers_payload())
    assert published.status_code == 201, published.text
    version_id = published.json()["id"]
    tiers = bank_env.scalars(
        select(BankPolicyRateTier).where(BankPolicyRateTier.policy_version_id == version_id)
    ).all()
    assert len(tiers) == 2
    for tier in tiers:
        tier.sub_rate = Decimal("1.0")
    bank_env.commit()

    listing = client.get(f"{BRANCHES}/2/policies")
    assert listing.status_code == 200, listing.text
    _assert_no_sub_rate(listing.json())

    resolved = client.get(
        f"{BRANCHES}/2/policies/resolve",
        params={"sign_date": "2026-12-15", "min_loan_amount": "1500000"},
    )
    assert resolved.status_code == 200, resolved.text
    resolved_body = resolved.json()
    assert resolved_body["matched_tier"]["pub_rate"] == "6"
    _assert_no_sub_rate(resolved_body)

    roster = client.get(ROSTER)
    assert roster.status_code == 200, roster.text
    _assert_no_sub_rate(roster.json())

    view = client.get(POLICY_VIEW)
    assert view.status_code == 200, view.text
    _assert_no_sub_rate(view.json())

    bank_env.expire_all()
    stored = bank_env.scalars(
        select(BankPolicyRateTier).where(BankPolicyRateTier.policy_version_id == version_id)
    ).all()
    assert all(tier.sub_rate == Decimal("1.0") for tier in stored)


def test_new_sign_ignores_legacy_bank_sub_rate_row(client: TestClient, order_env: dict) -> None:
    """旧政策行仍带 sub_rate 时，新签单只按对公/对私计合计，不写补贴字段与快照。"""
    db: Session = order_env["db"]
    policy = db.scalars(
        select(BankPolicyVersion).where(BankPolicyVersion.branch_id == order_env["branch_id"])
    ).one()
    policy.sub_rate = Decimal("1.200")
    db.commit()
    grant_bank_permissions(db)

    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(sales_policy_side="pub"),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    body = signed.json()
    # 6.8‰ × 200 万 = 13,600.00；旧行 1.2‰ 补贴不再参与（否则为 16,000.00）。
    assert Decimal(body["sales_policy_amount"]) == Decimal("13600.00")
    assert body["sales_pub_subsidy"] is False
    assert body["sales_pub_subsidy_rate"] is None
    assert "补贴" not in body["sales_policy"]
    assert "sub_rate" not in body["policy_snapshot"]
    assert "sub_rate" not in (body["policy_snapshot"].get("matched_tier") or {})

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.sales_pub_subsidy is False
    assert stored.sales_pub_subsidy_rate is None

    detail = client.get(f"{ORDERS}/{order['id']}")
    assert detail.status_code == 200, detail.text
    detail_body = detail.json()
    assert detail_body["sales_pub_subsidy"] is False
    assert detail_body["sales_pub_subsidy_rate"] is None
    assert "sub_rate" not in detail_body["policy_snapshot"]

    # 旧银行政策行只是历史归档，不被本次新签单改写。
    db.expire_all()
    archived = db.get(BankPolicyVersion, policy.id)
    assert archived is not None
    assert archived.sub_rate == Decimal("1.200")


def test_sign_rejects_explicit_legacy_subsidy_false(client: TestClient, order_env: dict) -> None:
    """旧客户端即使显式传 sales_pub_subsidy=false 也按未知字段 422 拒绝，不落任何签单状态。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(sales_pub_subsidy=False),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42201
    assert body["fieldErrors"]["sales_pub_subsidy"] == "不支持该字段"

    detail = client.get(f"{ORDERS}/{order['id']}")
    assert detail.status_code == 200, detail.text
    current = detail.json()
    assert current["stage"] == "sign"
    assert current["order_no"] is None
    assert current["sales_policy_amount"] is None
    assert current["sales_pub_subsidy"] is False
    assert current["sales_pub_subsidy_rate"] is None


def test_legacy_order_keeps_locked_subsidy_with_stage_special_on_disbursement(
    client: TestClient, order_env: dict
) -> None:
    """历史已签单补贴订单：只读字段与文案保留；放款重算沿用原补贴率并叠加阶段/特别。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            sales_policy_side="pub",
            sales_stage_applied=True,
            sales_special_applied=True,
        ),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    assert Decimal(signed.json()["sales_policy_amount"]) == Decimal("14900.00")

    db: Session = order_env["db"]
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    legacy_text = "对公 6.8‰ · 对公补贴 1‰ · 阶段政策 300 元/单 · 特别政策 0.5‰"
    stored.sales_pub_subsidy = True
    stored.sales_pub_subsidy_rate = Decimal("1.0")
    stored.sales_policy_amount = Decimal("16900.00")
    stored.sales_policy = legacy_text
    db.commit()

    detail = client.get(f"{ORDERS}/{order['id']}")
    assert detail.status_code == 200, detail.text
    legacy = detail.json()
    assert legacy["sales_pub_subsidy"] is True
    assert Decimal(legacy["sales_pub_subsidy_rate"]) == Decimal("1.000")
    assert Decimal(legacy["sales_policy_amount"]) == Decimal("16900.00")
    assert legacy["sales_policy"] == legacy_text

    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    disbursed = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": "1800000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    body = disbursed.json()
    # 180 万 × 6.8‰ = 12,240；180 万 × 1‰ = 1,800；阶段 300；特别 0.5‰ = 900。
    assert Decimal(body["sales_policy_amount"]) == Decimal("15240.00")
    assert body["sales_pub_subsidy"] is True
    assert Decimal(body["sales_pub_subsidy_rate"]) == Decimal("1.000")
    assert body["sales_policy"] == legacy_text

    db.expire_all()
    stored_after = db.get(MortgageOrder, order["id"])
    assert stored_after is not None
    assert stored_after.sales_pub_subsidy is True
    assert stored_after.sales_pub_subsidy_rate == Decimal("1.0")
    assert stored_after.sales_policy_amount == Decimal("15240.00")
    assert stored_after.sales_policy == legacy_text


def test_legacy_order_keeps_subsidy_on_combo_disbursement(
    client: TestClient, order_env: dict
) -> None:
    """历史组合贷补贴订单：放款按商贷部分（150 万）沿用原补贴率，公积金部分不计基数。"""
    order = _create_order(
        client,
        loan_method="组合贷",
        loan_amount="2500000.00",
        commercial_loan_amount="1800000.00",
        fund_loan_amount="700000.00",
    )
    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            loan_method="组合贷",
            loan_amount="2500000.00",
            commercial_loan_amount="1800000.00",
            fund_loan_amount="700000.00",
            sales_policy_side="pub",
        ),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    # 签单按商贷 180 万：6.8‰ → 12,240.00。
    assert Decimal(signed.json()["sales_policy_amount"]) == Decimal("12240.00")

    db: Session = order_env["db"]
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    stored.sales_pub_subsidy = True
    stored.sales_pub_subsidy_rate = Decimal("1.0")
    stored.sales_policy_amount = Decimal("14040.00")
    db.commit()

    approved = client.post(
        f"{ORDERS}/{order['id']}/approval",
        json=_approval_payload(
            approval_amount="2500000.00",
            approval_commercial_amount="1800000.00",
            approval_fund_amount="700000.00",
        ),
        headers=ORIGIN,
    )
    assert approved.status_code == 200, approved.text
    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    disbursed = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "amount_consistent": True,
            "disbursement_amount": "2500000.00",
            "disbursement_commercial_amount": "1500000.00",
            "disbursement_fund_amount": "1000000.00",
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    body = disbursed.json()
    # 150 万 ×（6.8‰ + 1‰）= 10,200 + 1,500 = 11,700.00。
    assert Decimal(body["sales_policy_amount"]) == Decimal("11700.00")
    assert body["sales_pub_subsidy"] is True
    assert Decimal(body["sales_pub_subsidy_rate"]) == Decimal("1.000")


def test_resign_after_reassign_clears_legacy_subsidy_and_recomputes(
    client: TestClient, order_env: dict
) -> None:
    """改派通过回到待签单后重新签单：属于新签单，清空历史补贴字段并按新政策重算。

    现有数据中确有「已签单 → 审批通过 → 改派通过 → 待签单」且仍带旧补贴字段的订单；
    重签必须写入 false/null，避免旧补贴继续参与后续放款重算。
    """
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(sales_policy_side="pub"),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text

    db: Session = order_env["db"]
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    stored.sales_pub_subsidy = True
    stored.sales_pub_subsidy_rate = Decimal("1.0")
    stored.sales_policy_amount = Decimal("15600.00")
    db.commit()

    # 模拟改派通过后生命周期回到 sign（与 reassignments.review_reassignment 一致）。
    stored.stage = "sign"
    stored.approval_result = "pending"
    stored.approval_date = None
    stored.approval_amount = None
    stored.policy_snapshot = None
    db.commit()

    resigned = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(sales_policy_side="pub"),
        headers=ORIGIN,
    )
    assert resigned.status_code == 200, resigned.text
    body = resigned.json()
    assert body["sales_pub_subsidy"] is False
    assert body["sales_pub_subsidy_rate"] is None
    assert Decimal(body["sales_policy_amount"]) == Decimal("13600.00")
    assert "补贴" not in body["sales_policy"]
    assert "sub_rate" not in body["policy_snapshot"]

    db.expire_all()
    refreshed = db.get(MortgageOrder, order["id"])
    assert refreshed is not None
    assert refreshed.sales_pub_subsidy is False
    assert refreshed.sales_pub_subsidy_rate is None
    assert refreshed.sales_policy_amount == Decimal("13600.00")
