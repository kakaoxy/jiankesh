"""信贷员列表 / 统计 / 新建 / 编辑离职测试。"""
# ruff: noqa: F811

from bank_fixtures import bank_env, login  # noqa: F401
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, LoanOfficer

OFFICERS = "/api/v1/loan-officers"
BANKS = "/api/v1/banks"


def test_list_officers_and_pagination(client: TestClient, bank_env: Session) -> None:
    response = client.get(OFFICERS, params={"page_size": 100})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 31
    assert body["page"] == 1
    assert body["page_size"] == 100
    assert len(body["items"]) == 31
    assert set(body["items"][0]) >= {
        "id",
        "bank_id",
        "bank_name",
        "branch_id",
        "branch_name",
        "name",
        "phone",
        "status",
        "leave_date",
    }

    response = client.get(OFFICERS, params={"page_size": 10, "page": 4})
    assert len(response.json()["items"]) == 1

    response = client.get(OFFICERS, params={"q": "张岚"})
    assert [item["name"] for item in response.json()["items"]] == ["张岚"]

    response = client.get(OFFICERS, params={"branch_id": 2, "page_size": 100})
    assert response.json()["total"] == 4

    response = client.get(OFFICERS, params={"status": "left", "page_size": 100})
    assert response.json()["total"] == 7
    assert all(item["status"] == "left" for item in response.json()["items"])

    response = client.get(OFFICERS, params={"bank_id": 3})
    assert response.json()["total"] == 4


def test_officer_stats(client: TestClient, bank_env: Session) -> None:
    response = client.get(f"{OFFICERS}/stats")
    assert response.status_code == 200, response.text
    assert response.json() == {
        "active_total": 24,
        "left_total": 7,
        "total": 31,
        "covered_branch_count": 8,
        "branch_total": 9,
        "month_added": 3,
        "contact_rate": 100,
    }

    response = client.get(f"{OFFICERS}/stats", params={"branch_id": 2})
    body = response.json()
    assert body["active_total"] == 3
    assert body["left_total"] == 1
    assert body["total"] == 4
    assert body["covered_branch_count"] == 1
    assert body["branch_total"] == 1


def test_officer_detail_and_404(client: TestClient, bank_env: Session) -> None:
    response = client.get(f"{OFFICERS}/1")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["name"] == "张岚"
    assert body["phone"] == "13800000001"
    assert body["bank_short_name"] == "兴业"
    assert body["branch_name"] == "静安"
    assert body["status"] == "active"

    response = client.get(f"{OFFICERS}/999")
    assert response.status_code == 404
    body = response.json()
    assert (body["code"], body["message"]) == (40413, "信贷员不存在")


def test_create_officer_normalizes_phone_and_writes_audit(
    client: TestClient, bank_env: Session
) -> None:
    response = client.post(
        OFFICERS,
        json={
            "branch_id": 2,
            "name": "测试员",
            "phone": "138 0013 8001",
            "other_contact": "微信 test",
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["phone"] == "13800138001"
    assert body["status"] == "active"
    assert body["leave_date"] is None
    assert body["bank_short_name"] == "中信"

    logs = bank_env.scalars(
        select(AuditLog).where(AuditLog.action_code == "bank.loan_officer.create")
    ).all()
    assert any(log.object_id == str(body["id"]) for log in logs)


def test_create_officer_duplicate_phone_per_branch(client: TestClient, bank_env: Session) -> None:
    payload = {"branch_id": 1, "name": "重复号码", "phone": "138 0000 0001"}
    response = client.post(OFFICERS, json=payload)
    assert response.status_code == 409
    body = response.json()
    assert (body["code"], body["message"]) == (40923, "该机构下已存在相同手机号")

    # 不同机构允许相同电话。
    payload["branch_id"] = 2
    payload["phone"] = "13800000001"
    assert client.post(OFFICERS, json=payload).status_code == 201


def test_create_officer_phone_and_leave_rules(client: TestClient, bank_env: Session) -> None:
    response = client.post(OFFICERS, json={"branch_id": 2, "name": "坏号码", "phone": "12345678"})
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (42215, "请输入有效的联系电话")

    response = client.post(
        OFFICERS,
        json={
            "branch_id": 2,
            "name": "离职无日期",
            "phone": "13800138002",
            "status": "left",
        },
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42201

    response = client.post(
        OFFICERS,
        json={
            "branch_id": 2,
            "name": "未来离职",
            "phone": "13800138003",
            "status": "left",
            "leave_date": "2099-01-01",
        },
    )
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (42217, "离职日期不能晚于今天")

    response = client.post(
        OFFICERS,
        json={
            "branch_id": 2,
            "name": "在职带日期",
            "phone": "13800138004",
            "status": "active",
            "leave_date": "2026-01-01",
        },
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42217


def test_create_officer_on_missing_branch_uses_42216(client: TestClient, bank_env: Session) -> None:
    response = client.post(
        OFFICERS, json={"branch_id": 99999, "name": "无机构", "phone": "13800138006"}
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42216


def test_search_wildcards_are_literal(client: TestClient, bank_env: Session) -> None:
    assert client.get(OFFICERS, params={"q": "%"}).json()["total"] == 0
    assert client.get(OFFICERS, params={"q": "%_"}).json()["total"] == 0


def test_month_added_keeps_left_officers(client: TestClient, bank_env: Session) -> None:
    before = client.get(f"{OFFICERS}/stats").json()["month_added"]
    created = client.post(
        OFFICERS, json={"branch_id": 2, "name": "当月离职", "phone": "13800138007"}
    )
    assert created.status_code == 201, created.text
    officer_id = created.json()["id"]
    left = client.patch(
        f"{OFFICERS}/{officer_id}", json={"status": "left", "leave_date": "2026-12-01"}
    )
    assert left.status_code == 200, left.text
    assert client.get(f"{OFFICERS}/stats").json()["month_added"] == before + 1


def test_roster_updated_at_ignores_left_officers(client: TestClient, bank_env: Session) -> None:
    before = client.get(f"{BANKS}/roster").json()["summary"]["updated_at"]
    left_id = bank_env.scalar(select(LoanOfficer.id).where(LoanOfficer.status == "left"))
    assert left_id is not None
    response = client.patch(f"{OFFICERS}/{left_id}", json={"remark": "离职后更新"})
    assert response.status_code == 200, response.text
    assert client.get(f"{BANKS}/roster").json()["summary"]["updated_at"] == before


def test_create_officer_on_disabled_branch(client: TestClient, bank_env: Session) -> None:
    response = client.patch(f"{BANKS}/branches/1", json={"status": "disabled"})
    assert response.status_code == 200

    response = client.post(
        OFFICERS, json={"branch_id": 1, "name": "停用机构", "phone": "13800138005"}
    )
    assert response.status_code == 422
    body = response.json()
    assert (body["code"], body["message"]) == (42216, "该机构已停用，不能新增信贷员")


def test_update_officer_leave_and_restore(client: TestClient, bank_env: Session) -> None:
    response = client.patch(f"{OFFICERS}/1", json={"status": "left", "leave_date": "2026-11-30"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "left"
    assert body["leave_date"] == "2026-11-30"

    response = client.patch(f"{OFFICERS}/1", json={"status": "active", "leave_date": "2026-11-30"})
    assert response.status_code == 422
    assert response.json()["code"] == 42217

    response = client.patch(f"{OFFICERS}/1", json={"status": "active"})
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "active"
    assert body["leave_date"] is None

    response = client.patch(f"{OFFICERS}/1", json={"status": "left"})
    assert response.status_code == 422
    assert response.json()["code"] == 42201

    logs = bank_env.scalars(
        select(AuditLog).where(AuditLog.action_code == "bank.loan_officer.update")
    ).all()
    assert len(logs) >= 2


def test_update_officer_branch_and_phone_conflict(client: TestClient, bank_env: Session) -> None:
    response = client.patch(f"{OFFICERS}/4", json={"branch_id": 3})
    assert response.status_code == 200, response.text
    assert response.json()["branch_id"] == 3

    response = client.patch(f"{OFFICERS}/1", json={"phone": "13800000008", "branch_id": 3})
    assert response.status_code == 409
    body = response.json()
    assert (body["code"], body["message"]) == (40923, "该机构下已存在相同手机号")


def test_update_officer_not_found_and_invalid(client: TestClient, bank_env: Session) -> None:
    response = client.patch(f"{OFFICERS}/999", json={"remark": "x"})
    assert response.status_code == 404
    assert response.json()["code"] == 40413

    response = client.patch(f"{OFFICERS}/1", json={"name": "x"})
    assert response.status_code == 422
    assert response.json()["code"] == 42201

    response = client.patch(f"{OFFICERS}/1", json={})
    assert response.status_code == 422
    assert response.json()["code"] == 42201


def test_officer_permissions(client: TestClient, bank_env: Session) -> None:
    login(client, "viewer", "Viewer@12345")
    assert client.get(OFFICERS).status_code == 403
    response = client.post(
        OFFICERS, json={"branch_id": 1, "name": "无权限", "phone": "13800138006"}
    )
    assert response.status_code == 403
    assert response.json()["code"] == 40301
