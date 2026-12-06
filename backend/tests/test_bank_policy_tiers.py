"""银行政策返点档位：发布、解析与金额边界（spec 002 §5.4.1/§6.10/§6.11）。"""
# ruff: noqa: F811

from bank_fixtures import bank_env  # noqa: F401
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import BankPolicyRateTier

BRANCHES = "/api/v1/banks/branches"


def _tiers_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "rate_tiers": [
            {
                "min_amount": "0",
                "pub_rate": "5",
                "pri_rate": "6",
                "sub_rate": "1",
                "company_pub_rate": "5.5",
                "company_pri_rate": "6.5",
                "company_sub_rate": "1.1",
            },
            {
                "min_amount": "1000000",
                "pub_rate": "6",
                "pri_rate": "7",
                "sub_rate": "1",
                "company_pub_rate": "6.5",
                "company_pri_rate": "7.5",
                "company_sub_rate": "1.2",
            },
        ],
        "effective_from": "2026-12-15",
        "change_note": "按金额分档",
    }
    payload.update(overrides)
    return payload


def test_publish_tiered_version(client: TestClient, bank_env: Session) -> None:
    response = client.post(f"{BRANCHES}/2/policies", json=_tiers_payload())
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["version_no"] == 5
    assert body["pub_rate"] is None
    assert body["pri_rate"] is None
    assert body["sub_rate"] is None
    assert [tier["min_amount"] for tier in body["rate_tiers"]] == ["0", "1000000"]
    assert [tier["pub_rate"] for tier in body["rate_tiers"]] == ["5", "6"]
    assert [tier["company_pub_rate"] for tier in body["rate_tiers"]] == ["5.5", "6.5"]
    assert [tier["company_pri_rate"] for tier in body["rate_tiers"]] == ["6.5", "7.5"]
    assert [tier["company_sub_rate"] for tier in body["rate_tiers"]] == ["1.1", "1.2"]

    versions = client.get(f"{BRANCHES}/2/policies").json()["items"]
    assert versions[0]["rate_tiers"] == body["rate_tiers"]
    assert versions[1]["rate_tiers"] is None

    stored = bank_env.query(BankPolicyRateTier).filter_by(policy_version_id=body["id"]).count()
    assert stored == 2


def test_resolve_tier_by_loan_amount(client: TestClient, bank_env: Session) -> None:
    assert client.post(f"{BRANCHES}/2/policies", json=_tiers_payload()).status_code == 201

    low = client.get(
        f"{BRANCHES}/2/policies/resolve",
        params={"sign_date": "2026-12-15", "min_loan_amount": "999999.99"},
    )
    assert low.status_code == 200, low.text
    assert low.json()["reason"] == "matched"
    assert low.json()["matched_tier"]["min_amount"] == "0"
    assert low.json()["matched_tier"]["pub_rate"] == "5"
    assert low.json()["matched_tier"]["company_pub_rate"] == "5.5"
    assert low.json()["matched_tier"]["company_pri_rate"] == "6.5"
    assert low.json()["matched_tier"]["company_sub_rate"] == "1.1"

    high = client.get(
        f"{BRANCHES}/2/policies/resolve",
        params={"sign_date": "2026-12-15", "min_loan_amount": "1000000"},
    )
    assert high.json()["matched_tier"]["min_amount"] == "1000000"
    assert high.json()["matched_tier"]["pri_rate"] == "7"


def test_resolve_tier_requires_amount(client: TestClient, bank_env: Session) -> None:
    assert client.post(f"{BRANCHES}/2/policies", json=_tiers_payload()).status_code == 201
    response = client.get(f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2026-12-15"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["reason"] == "amount_required"
    assert body["matched"]["version_no"] == 5
    assert body["matched_tier"] is None


def test_resolve_below_first_tier(client: TestClient, bank_env: Session) -> None:
    payload = _tiers_payload(
        rate_tiers=[
            {"min_amount": "500000", "pub_rate": "5"},
            {"min_amount": "1000000", "pub_rate": "6"},
        ]
    )
    assert client.post(f"{BRANCHES}/2/policies", json=payload).status_code == 201
    response = client.get(
        f"{BRANCHES}/2/policies/resolve",
        params={"sign_date": "2026-12-15", "min_loan_amount": "300000"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["reason"] == "below_min_amount"
    assert body["matched_tier"] is None
    assert "500000" in body["message"]


def test_flat_and_tier_rates_are_mutually_exclusive(client: TestClient, bank_env: Session) -> None:
    payload = _tiers_payload(pub_rate="6.4")
    response = client.post(f"{BRANCHES}/2/policies", json=payload)
    assert response.status_code == 422
    assert response.json()["code"] == 42220


def test_each_tier_requires_a_rate(client: TestClient, bank_env: Session) -> None:
    payload = _tiers_payload(
        rate_tiers=[{"min_amount": "0"}, {"min_amount": "1000000", "pub_rate": "6"}]
    )
    response = client.post(f"{BRANCHES}/2/policies", json=payload)
    assert response.status_code == 422
    assert response.json()["code"] == 42220


def test_tier_accepts_company_rate_only(client: TestClient, bank_env: Session) -> None:
    payload = _tiers_payload(
        rate_tiers=[
            {"min_amount": "0", "company_pub_rate": "5.5"},
            {"min_amount": "1000000", "company_pri_rate": "6.5"},
        ]
    )
    response = client.post(f"{BRANCHES}/2/policies", json=payload)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["rate_tiers"][0]["pub_rate"] is None
    assert body["rate_tiers"][0]["company_pub_rate"] == "5.5"
    assert body["rate_tiers"][1]["company_pri_rate"] == "6.5"

    resolved = client.get(
        f"{BRANCHES}/2/policies/resolve",
        params={"sign_date": "2026-12-15", "min_loan_amount": "1000000"},
    ).json()
    assert resolved["matched_tier"]["company_pri_rate"] == "6.5"


def test_tier_amount_validation(client: TestClient, bank_env: Session) -> None:
    negative = client.get(
        f"{BRANCHES}/2/policies/resolve",
        params={"sign_date": "2026-12-15", "min_loan_amount": "-1"},
    )
    assert negative.status_code == 422
    assert negative.json()["code"] == 42222

    too_precise = _tiers_payload(rate_tiers=[{"min_amount": "1.999", "pub_rate": "5"}])
    response = client.post(f"{BRANCHES}/2/policies", json=too_precise)
    assert response.status_code == 422
    assert response.json()["code"] == 42222


def test_flat_version_ignores_loan_amount(client: TestClient, bank_env: Session) -> None:
    response = client.get(
        f"{BRANCHES}/2/policies/resolve",
        params={"sign_date": "2026-12-01", "min_loan_amount": "2000000"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["reason"] == "matched"
    assert body["matched"]["version_no"] == 4
    assert body["matched_tier"] is None
    assert body["matched"]["pub_rate"] == "6.3"
