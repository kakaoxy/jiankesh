"""合作银行名册 / 详情 / 银行与机构写接口测试。"""
# ruff: noqa: F811

from bank_fixtures import bank_env, login  # noqa: F401
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, RolePermission

BANKS = "/api/v1/banks"
ROSTER = "/api/v1/banks/roster"


def test_roster_aggregates_and_items(client: TestClient, bank_env: Session) -> None:
    response = client.get(ROSTER)
    assert response.status_code == 200, response.text
    body = response.json()

    assert len(body["items"]) == 9
    summary = body["summary"]
    assert summary["bank_count"] == 9
    assert summary["district_count"] == 6
    assert summary["pub_bank_count"] == 4
    assert summary["max_pub_rate"] == "6.5"
    # Q2 确认口径：对私 5 家（含农商 2.0‰），§9.3 A1 的 4 为旧值。
    assert summary["pri_bank_count"] == 5
    assert summary["max_pri_rate"] == "7.5"
    assert summary["officer_active_total"] == 24
    assert summary["covered_branch_count"] == 8
    assert summary["branch_total"] == 9
    assert summary["updated_at"] == "2026-12-03T09:20:00+08:00"

    by_branch = {item["branch_id"]: item for item in body["items"]}
    zhongxin = by_branch[2]
    assert zhongxin["bank_name"] == "中信银行"
    assert zhongxin["bank_short_name"] == "中信"
    assert zhongxin["branch_name"] == "总行"
    assert zhongxin["district"] == "黄浦区"
    assert zhongxin["pub_rate"] == "6.3"
    assert zhongxin["pri_rate"] is None
    assert zhongxin["sub_rate"] == "1"
    assert zhongxin["company_pub_rate"] == "6.5"
    assert zhongxin["company_pri_rate"] is None
    assert zhongxin["company_sub_rate"] == "0.8"
    assert (zhongxin["stage_mode"], zhongxin["stage_value"]) == ("amount", "500")
    assert zhongxin["stage_note"] == "对公开卡且房东本人办理"
    assert (zhongxin["special_mode"], zhongxin["special_value"]) == ("ratio", "0.7")
    assert zhongxin["special_note"] == "元旦后放款，对公补贴万 7"
    assert zhongxin["effective_from"] == "2026-12-01"
    assert zhongxin["officers_active"] == 3
    assert zhongxin["officers_left"] == 1
    assert zhongxin["updated_at"] == "2026-11-28T09:10:00+08:00"

    xingye = by_branch[1]
    assert xingye["pri_rate"] == "7.5"
    assert xingye["pub_rate"] is None
    assert xingye["company_pri_rate"] == "7.3"
    assert (xingye["stage_mode"], xingye["stage_value"]) == ("ratio", "0.5")
    assert xingye["stage_note"] == "元旦后放款，元旦前无费用"


def test_roster_filters_do_not_change_summary(client: TestClient, bank_env: Session) -> None:
    response = client.get(ROSTER, params={"q": "建行"})
    body = response.json()
    assert [item["branch_id"] for item in body["items"]] == [6]
    assert body["summary"]["branch_total"] == 9
    assert body["summary"]["officer_active_total"] == 24

    response = client.get(ROSTER, params={"staff": "none"})
    assert [item["branch_id"] for item in response.json()["items"]] == [6]

    response = client.get(ROSTER, params={"staff": "has"})
    assert len(response.json()["items"]) == 8

    response = client.get(ROSTER, params={"q": "黄浦区"})
    assert [item["branch_id"] for item in response.json()["items"]] == [2, 5, 8]

    response = client.get(ROSTER, params={"q": "公积金"})
    assert [item["branch_id"] for item in response.json()["items"]] == [9]

    response = client.get(ROSTER, params={"q": "房东本人"})
    assert [item["branch_id"] for item in response.json()["items"]] == [2]

    response = client.get(ROSTER, params={"q": "对私补贴千 2"})
    assert [item["branch_id"] for item in response.json()["items"]] == [4]

    response = client.get(ROSTER, params={"q": "不存在的机构"})
    assert response.json()["items"] == []


def test_branch_detail_returns_current_version_and_stats(
    client: TestClient, bank_env: Session
) -> None:
    response = client.get(f"{BANKS}/branches/2")
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["bank"]["name"] == "中信银行"
    assert body["phone"] == "021-00000002"
    assert body["created_by_name"] == "林晚晴"
    assert body["policy_version_count"] == 4
    assert body["current_policy"]["version_no"] == 4
    assert body["current_policy"]["status"] == "effective"
    assert body["current_policy"]["pri_rate"] is None
    assert body["current_policy"]["company_pub_rate"] == "6.5"
    assert body["current_policy"]["company_pri_rate"] is None
    assert body["current_policy"]["company_sub_rate"] == "0.8"
    assert body["current_policy"]["stage_mode"] == "amount"
    assert body["current_policy"]["stage_value"] == "500"
    assert body["current_policy"]["special_mode"] == "ratio"
    assert body["current_policy"]["special_value"] == "0.7"
    assert body["current_policy"]["effective_to"] is None
    assert body["officer_stats"] == {"active": 3, "left": 1, "total": 4}


def test_bank_detail_lists_branches(client: TestClient, bank_env: Session) -> None:
    response = client.get(f"{BANKS}/2")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["name"] == "中信银行"
    assert len(body["branches"]) == 1
    assert body["branches"][0]["officers_active"] == 3


def test_missing_bank_and_branch_return_404(client: TestClient, bank_env: Session) -> None:
    response = client.get(f"{BANKS}/999")
    assert response.status_code == 404
    body = response.json()
    assert (body["code"], body["message"]) == (40410, "合作银行不存在")

    response = client.get(f"{BANKS}/branches/999")
    assert response.status_code == 404
    body = response.json()
    assert (body["code"], body["message"]) == (40411, "银行机构不存在")


def test_create_bank_duplicate_and_success(client: TestClient, bank_env: Session) -> None:
    payload = {"name": "招商银行", "short_name": "招行"}
    response = client.post(BANKS, json=payload)
    assert response.status_code == 201, response.text
    body = response.json()
    created_id = body["id"]
    assert body["short_name"] == "招行"
    assert body["status"] == "active"
    assert body["branches"] == []

    roster = client.get(ROSTER).json()
    assert created_id in {bank["id"] for bank in roster["unassigned_banks"]}
    assert created_id not in {item["bank_id"] for item in roster["items"]}

    response = client.post(BANKS, json={"name": "招商银行上海分行", "short_name": "招行"})
    assert response.status_code == 409
    body = response.json()
    assert (body["code"], body["message"]) == (40920, "银行简称已存在")

    logs = bank_env.scalars(
        select(AuditLog).where(AuditLog.action_code == "bank.branch.create")
    ).all()
    assert any(log.object_id == str(created_id) for log in logs)


def test_create_branch_duplicate_and_phone_canonical(client: TestClient, bank_env: Session) -> None:
    payload = {
        "bank_id": 2,
        "name": "徐汇",
        "full_name": "中信银行上海徐汇支行",
        "level": "branch",
        "city": "上海",
        "district": "徐汇",
        "phone": "021-0000 0002",
    }
    response = client.post(f"{BANKS}/branches", json=payload)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["phone"] == "021-00000002"
    assert body["sort_order"] == 3

    response = client.post(
        f"{BANKS}/branches",
        json={**payload, "full_name": "中信银行上海徐汇第二支行"},
    )
    assert response.status_code == 409
    body = response.json()
    assert (body["code"], body["message"]) == (40921, "该银行下已存在同名机构")


def test_update_bank_and_branch(client: TestClient, bank_env: Session) -> None:
    response = client.patch(f"{BANKS}/1", json={})
    assert response.status_code == 422
    assert response.json()["code"] == 42201

    response = client.patch(f"{BANKS}/1", json={"remark": "重点维护"})
    assert response.status_code == 200
    assert response.json()["remark"] == "重点维护"

    response = client.patch(
        f"{BANKS}/branches/1", json={"contact_name": "王敏", "phone": "021-00000013"}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["contact_name"] == "王敏"
    assert body["phone"] == "021-00000013"

    logs = bank_env.scalars(
        select(AuditLog).where(AuditLog.action_code == "bank.branch.update")
    ).all()
    assert len(logs) >= 2


def test_roster_requires_both_view_permissions(client: TestClient, bank_env: Session) -> None:
    login(client, "admin", "Admin@12345")
    bank_env.query(RolePermission).filter_by(role_id=1, permission_key="bank.policy.view").delete()
    bank_env.commit()
    response = client.get(ROSTER)
    assert response.status_code == 403
    assert response.json()["code"] == 40301


def test_bank_permissions_reject_viewer(client: TestClient, bank_env: Session) -> None:
    login(client, "viewer", "Viewer@12345")
    assert client.get(ROSTER).status_code == 403
    response = client.post(BANKS, json={"name": "招商银行", "short_name": "招行"})
    assert response.status_code == 403
    body = response.json()
    assert (body["code"], body["message"]) == (40301, "无访问权限")
