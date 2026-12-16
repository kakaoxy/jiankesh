"""银行政策版本：列表、发布边界、按签单日解析。"""
# ruff: noqa: F811

from datetime import date

from bank_fixtures import bank_env, login  # noqa: F401
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, BankPolicyVersion

BANKS = "/api/v1/banks"
BRANCHES = "/api/v1/banks/branches"


def _publish_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "pub_rate": "6.4",
        "pri_rate": "2.5",
        "effective_from": "2026-12-15",
        "change_note": "测试发布",
    }
    payload.update(overrides)
    return payload


def test_list_policy_versions(client: TestClient, bank_env: Session) -> None:
    response = client.get(f"{BRANCHES}/2/policies")
    assert response.status_code == 200, response.text
    items = response.json()["items"]
    assert [item["version_no"] for item in items] == [4, 3, 2, 1]
    assert items[0]["is_current"] is True
    assert items[0]["status"] == "effective"
    assert items[0]["effective_to"] is None
    assert items[0]["pub_rate"] == "6.3"
    assert items[0]["order_signed_count"] is None
    assert items[1]["status"] == "stopped"
    assert items[0]["published_by_name"] == "林晚晴"
    assert items[0]["published_at"].startswith("2026-11-28")

    response = client.get(f"{BRANCHES}/999/policies")
    assert response.status_code == 404
    assert response.json()["code"] == 40411


def test_publish_closes_previous_version(client: TestClient, bank_env: Session) -> None:
    response = client.post(f"{BRANCHES}/2/policies", json=_publish_payload())
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["version_no"] == 5
    assert body["is_current"] is True
    assert body["effective_to"] is None
    assert body["pub_rate"] == "6.4"

    old = bank_env.scalars(
        select(BankPolicyVersion).where(
            BankPolicyVersion.branch_id == 2, BankPolicyVersion.version_no == 4
        )
    ).one()
    assert old.is_current is False
    assert old.effective_to == date(2026, 12, 14)

    logs = bank_env.scalars(
        select(AuditLog).where(AuditLog.action_code == "bank.policy.update")
    ).all()
    assert any(log.object_id == str(body["id"]) for log in logs)


def test_publish_rejects_effective_date_not_after_current(
    client: TestClient, bank_env: Session
) -> None:
    response = client.post(
        f"{BRANCHES}/2/policies", json=_publish_payload(effective_from="2026-12-01")
    )
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (42211, "生效日期必须晚于现行版本起始日")

    response = client.post(
        f"{BRANCHES}/2/policies", json=_publish_payload(effective_from="2026-10-01")
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42211


def test_publish_rejects_date_before_branch_created(client: TestClient, bank_env: Session) -> None:
    response = client.post(
        f"{BRANCHES}/2/policies", json=_publish_payload(effective_from="2025-03-17")
    )
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (42212, "生效日期不能早于机构建档日")


def test_publish_rejects_empty_rates_and_policies(client: TestClient, bank_env: Session) -> None:
    payload = {
        "effective_from": "2027-01-01",
        "stage_note": "  ",
        "special_note": None,
    }
    response = client.post(f"{BRANCHES}/2/policies", json=payload)
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (42213, "请至少填写一项返点或政策")


def test_publish_company_rates_only(client: TestClient, bank_env: Session) -> None:
    response = client.post(
        f"{BRANCHES}/2/policies",
        json={
            "company_pub_rate": "10",
            "company_pri_rate": "2.5",
            "company_sub_rate": "0.8",
            "effective_from": "2026-12-16",
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["version_no"] == 5
    assert (body["pub_rate"], body["pri_rate"]) == (None, None)
    assert "sub_rate" not in body
    assert (body["company_pub_rate"], body["company_pri_rate"], body["company_sub_rate"]) == (
        "10",
        "2.5",
        "0.8",
    )

    listing = client.get(f"{BRANCHES}/2/policies").json()["items"][0]
    assert listing["company_pub_rate"] == "10"

    resolved = client.get(
        f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2026-12-16"}
    ).json()
    assert resolved["matched"]["version_no"] == 5
    assert resolved["matched"]["company_pub_rate"] == "10"
    assert resolved["matched"]["company_pri_rate"] == "2.5"
    assert resolved["matched"]["company_sub_rate"] == "0.8"


def test_stage_ratio_round_trip(client: TestClient, bank_env: Session) -> None:
    response = client.post(
        f"{BRANCHES}/2/policies",
        json={
            "pub_rate": "6.4",
            "stage_mode": "ratio",
            "stage_value": "0.6",
            "stage_note": "阶段比例测试",
            "effective_from": "2026-12-17",
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["stage_mode"], body["stage_value"], body["stage_note"]) == (
        "ratio",
        "0.6",
        "阶段比例测试",
    )

    resolved = client.get(
        f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2026-12-17"}
    ).json()
    assert resolved["matched"]["stage_mode"] == "ratio"
    assert resolved["matched"]["stage_value"] == "0.6"
    assert resolved["matched"]["stage_note"] == "阶段比例测试"


def test_special_amount_round_trip(client: TestClient, bank_env: Session) -> None:
    response = client.post(
        f"{BRANCHES}/2/policies",
        json={
            "company_pub_rate": "6.6",
            "special_mode": "amount",
            "special_value": "1000.5",
            "special_note": "特别金额测试",
            "effective_from": "2026-12-18",
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["special_mode"], body["special_value"], body["special_note"]) == (
        "amount",
        "1000.5",
        "特别金额测试",
    )

    resolved = client.get(
        f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2026-12-18"}
    ).json()
    assert resolved["matched"]["special_mode"] == "amount"
    assert resolved["matched"]["special_value"] == "1000.5"
    assert resolved["matched"]["special_note"] == "特别金额测试"


def test_policy_mode_requires_value(client: TestClient, bank_env: Session) -> None:
    response = client.post(
        f"{BRANCHES}/2/policies",
        json={"stage_mode": "ratio", "effective_from": "2027-01-01"},
    )
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (42213, "阶段政策需同时填写方式与数值")

    response = client.post(
        f"{BRANCHES}/2/policies",
        json={"special_value": "1", "effective_from": "2027-01-01"},
    )
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (42213, "特别政策需同时填写方式与数值")


def test_policy_value_boundaries(client: TestClient, bank_env: Session) -> None:
    over_ratio = client.post(
        f"{BRANCHES}/2/policies",
        json={"stage_mode": "ratio", "stage_value": "30.1", "effective_from": "2027-01-01"},
    )
    assert over_ratio.status_code == 422
    assert over_ratio.json()["code"] == 42213

    over_amount = client.post(
        f"{BRANCHES}/2/policies",
        json={
            "special_mode": "amount",
            "special_value": "1000000000.01",
            "effective_from": "2027-01-01",
        },
    )
    assert over_amount.status_code == 422
    assert over_amount.json()["code"] == 42213

    too_precise = client.post(
        f"{BRANCHES}/2/policies",
        json={
            "stage_mode": "amount",
            "stage_value": "100.001",
            "effective_from": "2027-01-01",
        },
    )
    assert too_precise.status_code == 422
    assert too_precise.json()["code"] == 42213

    ratio_two_decimals = client.post(
        f"{BRANCHES}/2/policies",
        json={
            "stage_mode": "ratio",
            "stage_value": "0.75",
            "effective_from": "2027-01-01",
        },
    )
    assert ratio_two_decimals.status_code == 422
    body = ratio_two_decimals.json()
    assert (body["code"], body["message"]) == (42213, "阶段政策最多 1 位小数")


def test_publish_rejects_bad_rate_precision_and_range(
    client: TestClient, bank_env: Session
) -> None:
    response = client.post(
        f"{BRANCHES}/2/policies",
        json={
            "pub_rate": "6.55",
            "effective_from": "2027-01-01",
        },
    )
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (
        42214,
        "返点需在 0–30‰ 之间且最多 1 位小数",
    )

    response = client.post(
        f"{BRANCHES}/2/policies",
        json={"pub_rate": "0", "effective_from": "2027-01-01"},
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42214


def test_resolve_by_sign_date(client: TestClient, bank_env: Session) -> None:
    response = client.get(f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2026-11-18"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["reason"] == "matched"
    assert body["matched"]["version_no"] == 3
    assert body["matched"]["pub_rate"] == "6"
    assert body["next_effective_from"] is None
    assert body["version_count"] == 4
    assert "V3" in body["message"]

    response = client.get(f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2026-11-30"})
    assert response.json()["matched"]["version_no"] == 3

    response = client.get(f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2026-12-01"})
    matched = response.json()["matched"]
    assert matched["version_no"] == 4
    assert matched["company_pub_rate"] == "6.5"
    assert matched["company_pri_rate"] is None
    assert matched["company_sub_rate"] == "0.8"
    assert (matched["stage_mode"], matched["stage_value"], matched["stage_note"]) == (
        "amount",
        "500",
        "对公开卡且房东本人办理",
    )
    assert (matched["special_mode"], matched["special_value"], matched["special_note"]) == (
        "ratio",
        "0.7",
        "元旦后放款，对公补贴万 7",
    )


def test_resolve_before_first_and_no_policy(client: TestClient, bank_env: Session) -> None:
    response = client.get(f"{BRANCHES}/2/policies/resolve", params={"sign_date": "2025-03-17"})
    body = response.json()
    assert body["reason"] == "before_first"
    assert body["matched"] is None
    assert body["next_effective_from"] == "2025-03-18"
    assert body["version_count"] == 4

    branch = client.post(
        f"{BANKS}/branches",
        json={
            "bank_id": 2,
            "name": "测试机构",
            "full_name": "中信银行上海测试支行",
            "level": "branch",
            "city": "上海",
            "district": "浦东新区",
            "phone": "021-00000014",
        },
    ).json()
    response = client.get(
        f"{BRANCHES}/{branch['id']}/policies/resolve", params={"sign_date": "2026-01-01"}
    )
    body = response.json()
    assert body["reason"] == "no_policy"
    assert body["matched"] is None
    assert body["version_count"] == 0


def test_resolve_no_version_between_coverage(client: TestClient, bank_env: Session) -> None:
    branch = client.post(
        f"{BANKS}/branches",
        json={
            "bank_id": 2,
            "name": "断档机构",
            "full_name": "中信银行上海断档支行",
            "level": "branch",
            "city": "上海",
            "district": "浦东新区",
            "phone": "021-00000014",
        },
    ).json()
    bank_env.add(
        BankPolicyVersion(
            branch_id=branch["id"],
            version_no=1,
            pri_rate=6,
            effective_from=date(2025, 1, 1),
            effective_to=date(2025, 6, 30),
            is_current=True,
        )
    )
    bank_env.commit()

    response = client.get(
        f"{BRANCHES}/{branch['id']}/policies/resolve", params={"sign_date": "2026-01-01"}
    )
    body = response.json()
    assert body["reason"] == "no_version"
    assert body["matched"] is None
    assert body["version_count"] == 1


def test_missing_sign_date_and_branch(client: TestClient, bank_env: Session) -> None:
    response = client.get(f"{BRANCHES}/2/policies/resolve")
    assert response.status_code == 422
    assert response.json()["code"] == 42201

    response = client.get(f"{BRANCHES}/999/policies/resolve", params={"sign_date": "2026-01-01"})
    assert response.status_code == 404
    assert response.json()["code"] == 40411


def test_policy_publish_permission(client: TestClient, bank_env: Session) -> None:
    login(client, "viewer", "Viewer@12345")
    response = client.post(f"{BRANCHES}/2/policies", json=_publish_payload())
    assert response.status_code == 403
    assert response.json()["code"] == 40301


def test_publish_serializes_round_rates_without_scientific_notation(
    client: TestClient, bank_env: Session
) -> None:
    """10/20/30‰ 是合法值，不能被 Decimal.normalize() 序列化成 1E+1。"""
    payload = _publish_payload(
        pub_rate="10", pri_rate="20", company_sub_rate="30", effective_from="2026-12-16"
    )
    response = client.post(f"{BRANCHES}/2/policies", json=payload)
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["pub_rate"], body["pri_rate"], body["company_sub_rate"]) == ("10", "20", "30")
    assert "sub_rate" not in body

    listing = client.get(f"{BRANCHES}/2/policies").json()["items"][0]
    assert (listing["pub_rate"], listing["pri_rate"], listing["company_sub_rate"]) == (
        "10",
        "20",
        "30",
    )


def test_publish_rejects_retired_employee_subsidy(client: TestClient, bank_env: Session) -> None:
    response = client.post(
        f"{BRANCHES}/2/policies",
        json=_publish_payload(sub_rate="1"),
    )
    assert response.status_code == 422

    versions = client.get(f"{BRANCHES}/2/policies").json()["items"]
    assert [item["version_no"] for item in versions] == [4, 3, 2, 1]
