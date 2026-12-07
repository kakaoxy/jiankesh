"""商户门店 / 经纪人模块接口测试（假数据）。"""

# ruff: noqa: F811

from fastapi.testclient import TestClient
from merchant_fixtures import PASSWORD, login, merchant_env  # noqa: F401
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import AuditLog, RolePermission

STORES = "/api/v1/merchant/stores"
AGENTS = "/api/v1/merchant/agents"
OWNERS = "/api/v1/merchant/owners"


def _create_store(
    client: TestClient,
    owner_id: int = 4,
    name: str = "静安寺门店",
    **extra: object,
) -> dict:
    response = client.post(STORES, json={"owner_id": owner_id, "name": name, **extra})
    assert response.status_code == 201, response.text
    return response.json()


def _create_agent(client: TestClient, store_id: int, name: str = "王骁", **extra: object) -> dict:
    response = client.post(AGENTS, json={"store_id": store_id, "name": name, **extra})
    assert response.status_code == 201, response.text
    return response.json()


def test_store_crud_stats_cascade_and_audit(client: TestClient, merchant_env: Session) -> None:
    db = merchant_env
    store_a = _create_store(
        client,
        owner_id=4,
        name="静安寺门店",
        company="上海澄明房地产经纪有限公司",
        district="静安区",
        area="南京西路",
        address="南京西路1266号恒隆广场2座31F",
        remark="主力门店",
    )
    _create_store(client, owner_id=6, name="七宝门店", status="disabled")

    assert store_a["owner_name"] == "沈嘉禾"
    assert store_a["agent_total"] == 0
    _create_agent(client, store_a["id"], "王骁", phone="13812345678")
    _create_agent(client, store_a["id"], "赵倩", status="disabled")
    _create_agent(client, store_a["id"], "陈墨")

    detail = client.get(f"{STORES}/{store_a['id']}").json()
    assert detail["agent_total"] == 3
    assert detail["agent_active"] == 2
    assert detail["agent_disabled"] == 1

    listing = client.get(STORES).json()
    assert listing["total"] == 2
    row = next(item for item in listing["items"] if item["id"] == store_a["id"])
    assert (row["agent_total"], row["agent_active"], row["agent_disabled"]) == (3, 2, 1)

    stats = client.get(f"{STORES}/stats").json()
    assert stats["store_total"] == 2
    assert stats["store_active"] == 1
    assert stats["store_disabled"] == 1
    assert (stats["agent_total"], stats["agent_active"], stats["agent_disabled"]) == (3, 2, 1)
    assert stats["owner_count"] == 2
    assert stats["missing_agent_store_count"] == 1
    assert [item["name"] for item in stats["missing_stores"]] == ["七宝门店"]
    assert stats["districts"] == ["静安区"]

    updated = client.patch(f"{STORES}/{store_a['id']}", json={"status": "disabled"})
    assert updated.status_code == 200, updated.text
    assert updated.json()["status"] == "disabled"
    assert client.get(f"{STORES}/stats").json()["store_active"] == 0

    deleted = client.delete(f"{STORES}/{store_a['id']}")
    assert deleted.status_code == 200, deleted.text
    assert deleted.json() == {"deleted_agents": 3}
    assert client.get(f"{STORES}/{store_a['id']}").status_code == 404
    assert client.get(AGENTS).json()["total"] == 0
    assert client.get(f"{STORES}/stats").json()["agent_total"] == 0

    delete_log = db.scalar(select(AuditLog).where(AuditLog.action_code == "merchant.store.delete"))
    assert delete_log is not None
    assert delete_log.after_json == {"deleted": True, "deleted_agents": 3}

    codes = set(
        db.scalars(
            select(AuditLog.action_code).where(AuditLog.action_code.like("merchant.%"))
        ).all()
    )
    assert {
        "merchant.store.create",
        "merchant.store.update",
        "merchant.store.delete",
        "merchant.agent.create",
    } <= codes


def test_store_and_agent_validation(client: TestClient, merchant_env: Session) -> None:
    assert client.post(STORES, json={"owner_id": 4, "name": ""}).status_code == 422
    assert client.post(STORES, json={"owner_id": 4, "name": "门" * 31}).status_code == 422
    assert client.post(STORES, json={"owner_id": 4, "name": "  "}).status_code == 422

    bad_owner = client.post(STORES, json={"owner_id": 7, "name": "外部门店"})
    assert bad_owner.status_code == 422
    assert bad_owner.json()["code"] == 42222

    missing_owner = client.post(STORES, json={"owner_id": 9999, "name": "幽灵门店"})
    assert missing_owner.json()["code"] == 42222

    # 门店名称不唯一：同名允许。
    first = _create_store(client, name="同名门店")
    second = _create_store(client, name="同名门店")
    assert first["id"] != second["id"]

    store = _create_store(client)
    assert client.patch(f"{STORES}/{store['id']}", json={}).status_code == 422

    bad_phone = client.post(
        AGENTS, json={"store_id": store["id"], "name": "王骁", "phone": "12345"}
    )
    assert bad_phone.status_code == 422
    assert bad_phone.json()["code"] == 42221

    ok_phone = _create_agent(client, store["id"], phone="13812345678")
    blank_phone = _create_agent(client, store["id"], name="空白手机", phone="")
    assert blank_phone["phone"] is None
    assert ok_phone["phone"] == "13812345678"

    assert client.post(AGENTS, json={"store_id": store["id"], "name": "王"}).status_code == 422
    missing_store = client.post(AGENTS, json={"store_id": 9999, "name": "王骁"})
    assert missing_store.status_code == 422
    assert missing_store.json()["code"] == 42223

    detail = client.get(f"{STORES}/9999")
    assert detail.status_code == 404
    assert detail.json()["code"] == 40421
    agent_detail = client.get(f"{AGENTS}/9999")
    assert agent_detail.status_code == 404
    assert agent_detail.json()["code"] == 40422


def test_sales_scope_enforced_in_service(client: TestClient, merchant_env: Session) -> None:
    own = _create_store(client, owner_id=4, name="沈嘉禾门店")
    other = _create_store(client, owner_id=5, name="许文澜门店")
    _create_agent(client, own["id"], "王骁")
    other_agent = _create_agent(client, other["id"], "李让")

    login(client, "shenjh", PASSWORD)

    listing = client.get(STORES).json()
    assert listing["total"] == 1
    assert listing["items"][0]["id"] == own["id"]

    assert client.get(f"{STORES}/{other['id']}").status_code == 404
    assert client.patch(f"{STORES}/{other['id']}", json={"status": "disabled"}).status_code == 404
    assert client.delete(f"{STORES}/{other['id']}").status_code == 404

    forbidden = client.post(STORES, json={"owner_id": 5, "name": "越权门店"})
    assert forbidden.status_code == 403
    assert forbidden.json()["code"] == 40304
    assert _create_store(client, owner_id=4, name="本人新门店")["owner_id"] == 4

    owners = client.get(OWNERS).json()
    assert [item["name"] for item in owners] == ["沈嘉禾"]
    options = client.get(f"{STORES}/options").json()
    assert {item["id"] for item in options} == {own["id"], options[0]["id"]}

    agents = client.get(AGENTS).json()
    assert agents["total"] == 1
    assert agents["items"][0]["store_id"] == own["id"]
    assert client.get(f"{AGENTS}/{other_agent['id']}").status_code == 404

    assert client.patch(f"{STORES}/{own['id']}", json={"remark": "本人维护"}).status_code == 200
    assert client.get(f"{STORES}/stats").json()["store_total"] == 2

    csv_response = client.get(f"{STORES}/export")
    assert csv_response.status_code == 200
    assert csv_response.headers["x-export-rows"] == "2"
    assert "许文澜门店" not in csv_response.text


def test_agent_crud_and_phone_masking(client: TestClient, merchant_env: Session) -> None:
    db = merchant_env
    store = _create_store(client)
    agent = _create_agent(client, store["id"], "王骁", phone="13812345678", remark="主力报单人")

    listing = client.get(AGENTS).json()
    assert listing["total"] == 1
    assert listing["items"][0]["phone"] == "138****5678"
    assert listing["items"][0]["phone_masked"] is True

    admin_view = client.get(f"{AGENTS}/{agent['id']}").json()
    assert admin_view["phone"] == "13812345678"
    assert admin_view["phone_masked"] is False

    login(client, "shenjh", PASSWORD)
    assert client.get(f"{AGENTS}/{agent['id']}").json()["phone"] == "13812345678"

    # 去掉 merchant.agent.update 后详情按规格脱敏。
    db.execute(
        delete(RolePermission).where(
            RolePermission.role_id == 2,
            RolePermission.permission_key == "merchant.agent.update",
        )
    )
    db.commit()
    login(client, "shenjh", PASSWORD)
    masked = client.get(f"{AGENTS}/{agent['id']}").json()
    assert masked["phone"] == "138****5678"
    assert masked["phone_masked"] is True
    db.add(RolePermission(role_id=2, permission_key="merchant.agent.update"))
    db.commit()

    login(client)
    updated = client.patch(
        f"{AGENTS}/{agent['id']}", json={"name": "王骁骁", "phone": "13987654321"}
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["name"] == "王骁骁"
    assert updated.json()["phone"] == "13987654321"

    cleared = client.patch(f"{AGENTS}/{agent['id']}", json={"phone": ""})
    assert cleared.json()["phone"] is None

    assert client.delete(f"{AGENTS}/{agent['id']}").json() == {"id": agent["id"]}
    assert client.get(AGENTS).json()["total"] == 0
    assert client.get(f"{AGENTS}/{agent['id']}").status_code == 404


def test_agent_in_disabled_store_can_still_be_edited(
    client: TestClient, merchant_env: Session
) -> None:
    store = _create_store(client)
    agent = _create_agent(client, store["id"], "王骁")
    assert client.patch(f"{STORES}/{store['id']}", json={"status": "disabled"}).status_code == 200

    # 前端整表提交会带未变更的 store_id，不能被“门店已停用”拦截。
    updated = client.patch(
        f"{AGENTS}/{agent['id']}", json={"store_id": store["id"], "name": "王骁骁"}
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["name"] == "王骁骁"

    other = _create_store(client, owner_id=5, name="徐家汇门店", status="disabled")
    moved = client.patch(f"{AGENTS}/{agent['id']}", json={"store_id": other["id"]})
    assert moved.status_code == 422
    assert moved.json()["fieldErrors"]["store_id"] == "门店已停用，不能转入经纪人"


def test_pagination_filters_and_sorting(client: TestClient, merchant_env: Session) -> None:
    created: list[int] = []
    for index in range(12):
        store = _create_store(
            client,
            owner_id=4 if index % 2 == 0 else 5,
            name=f"门店{index + 1:02d}",
            district="静安区" if index % 2 == 0 else "浦东新区",
            status="disabled" if index % 4 == 3 else "active",
        )
        created.append(store["id"])
    _create_agent(client, created[0], "王骁")

    first_page = client.get(STORES, params={"page": 1, "page_size": 8}).json()
    assert first_page["total"] == 12
    assert len(first_page["items"]) == 8
    assert [item["id"] for item in first_page["items"]] == sorted(created, reverse=True)[:8]

    second_page = client.get(STORES, params={"page": 2, "page_size": 8}).json()
    assert len(second_page["items"]) == 4
    assert client.get(STORES, params={"page": 3, "page_size": 8}).json()["items"] == []

    assert client.get(STORES, params={"keyword": "门店12"}).json()["total"] == 1
    assert client.get(STORES, params={"keyword": "沈嘉禾"}).json()["total"] == 6
    assert client.get(STORES, params={"district": "静安区"}).json()["total"] == 6
    assert client.get(STORES, params={"status": "disabled"}).json()["total"] == 3
    assert client.get(STORES, params={"owner_id": 5}).json()["total"] == 6
    assert client.get(STORES, params={"missing_agents": "true"}).json()["total"] == 11
    assert client.get(STORES, params={"page_size": 0}).status_code == 422
    assert client.get(STORES, params={"page_size": 101}).status_code == 422

    stats = client.get(f"{STORES}/stats").json()
    assert stats["missing_agent_store_count"] == 11


def test_agent_filters_and_stats(client: TestClient, merchant_env: Session) -> None:
    store_a = _create_store(client, owner_id=4, name="甲门店")
    store_b = _create_store(client, owner_id=5, name="乙门店")
    _create_agent(client, store_a["id"], "王骁", phone="13812345678")
    _create_agent(client, store_a["id"], "赵倩", status="disabled")
    _create_agent(client, store_b["id"], "李让")

    stats = client.get(f"{AGENTS}/stats").json()
    assert (stats["agent_total"], stats["agent_active"], stats["agent_disabled"]) == (3, 2, 1)
    assert stats["covered_store_count"] == 2
    assert stats["store_total"] == 2
    assert stats["missing_agent_store_count"] == 0
    assert (stats["agent_total"], stats["store_total"]) == (3, 2)

    assert client.get(AGENTS, params={"store_id": store_a["id"]}).json()["total"] == 2
    assert client.get(AGENTS, params={"owner_id": 5}).json()["total"] == 1
    assert client.get(AGENTS, params={"status": "disabled"}).json()["total"] == 1
    assert client.get(AGENTS, params={"keyword": "赵"}).json()["total"] == 1
    assert client.get(AGENTS, params={"keyword": "13812345678"}).json()["total"] == 1
    assert client.get(AGENTS, params={"keyword": "乙门店"}).json()["total"] == 1

    empty_stats = client.get(f"{STORES}/stats").json()
    assert empty_stats["missing_agent_store_count"] == 0


def test_covered_store_count_only_counts_active_agents(
    client: TestClient, merchant_env: Session
) -> None:
    covered = _create_store(client, owner_id=4, name="甲门店")
    disabled_only = _create_store(client, owner_id=5, name="乙门店")
    _create_agent(client, covered["id"], "王骁")
    _create_agent(client, disabled_only["id"], "赵倩", status="disabled")

    stats = client.get(f"{AGENTS}/stats").json()
    assert stats["store_total"] == 2
    assert stats["agent_active"] == 1
    assert stats["covered_store_count"] == 1
    assert stats["missing_agent_store_count"] == 1


def test_exports(client: TestClient, merchant_env: Session) -> None:
    store = _create_store(client, name="静安寺门店", district="静安区")
    _create_store(client, owner_id=5, name="陆家嘴门店", status="disabled")
    _create_agent(client, store["id"], "王骁", phone="13812345678")

    response = client.get(f"{STORES}/export")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "merchant-stores-" in response.headers["content-disposition"]
    assert response.headers["x-export-rows"] == "2"
    body = response.text
    assert body.startswith("\ufeff门店编码")
    assert f"MS-{store['id']:04d}" in body
    assert "静安寺门店" in body

    agent_response = client.get(f"{AGENTS}/export")
    assert agent_response.status_code == 200
    assert agent_response.headers["x-export-rows"] == "1"
    assert "138****5678" in agent_response.text
    assert "13812345678" not in agent_response.text


def test_permission_denied(client: TestClient, merchant_env: Session) -> None:
    login(client, "outsider", PASSWORD)
    response = client.get(STORES)
    assert response.status_code == 403
    assert response.json()["code"] == 40301
    assert client.post(STORES, json={"owner_id": 4, "name": "越权门店"}).status_code == 403
    assert client.get(AGENTS).status_code == 403
    assert client.get(f"{STORES}/stats").status_code == 403
    assert client.get(f"{STORES}/options").status_code == 403
    assert client.get(f"{AGENTS}/stats").status_code == 403
    assert client.get(f"{STORES}/export").status_code == 403
