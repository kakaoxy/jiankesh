"""2026-12-17 审查回归（R6 int4）：银行/机构/政策/信贷员/商户域越界 int4 ID 防护。"""

# ruff: noqa: F811

from collections.abc import Iterator

import pytest
from bank_fixtures import grant_bank_permissions, login
from fastapi.testclient import TestClient
from merchant_fixtures import PASSWORD, grant_merchant_permissions, reset_merchant
from sqlalchemy import text, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db_ids import DB_ID_MAX, is_valid_db_id
from app.core.security import hash_password
from app.models import User, UserRole
from scripts.bank_demo_data import reset_demo, seed_demo

API = "/api/v1"
BANKS = f"{API}/banks"
OFFICERS = f"{API}/loan-officers"
STORES = f"{API}/merchant/stores"
AGENTS = f"{API}/merchant/agents"

BIG = 3_000_000_000
HUGE = 10**20
INVALID_IDS = (BIG, HUGE, 0, -1)
BRANCH_PAYLOAD = {
    "name": "越界探针机构",
    "full_name": "越界银行股份有限公司上海探针支行",
    "city": "上海",
    "district": "浦东新区",
    "phone": "021-00009999",
}


def _expected_id_message(value: int) -> str:
    return f"不能大于 {DB_ID_MAX}" if value > DB_ID_MAX else "不能小于 1"


def _assert_error(response: object, status: int, code: int, message: str) -> dict:
    assert response.status_code == status, response.text  # type: ignore[attr-defined]
    body = response.json()  # type: ignore[attr-defined]
    assert (body["code"], body["message"]) == (code, message), body
    return body


def _assert_field_error(response: object, field: str, message: str) -> None:
    body = _assert_error(response, 422, 42201, message)
    assert body["fieldErrors"] == {field: message}, body


def _ensure_sales_owner(db: Session) -> None:
    """夹具：商户门店 owner_id 需关联真实 sales 用户（假数据，不涉及登录）。"""
    if db.get(User, 4) is not None:
        return
    db.add(
        User(
            id=4,
            name="沈嘉禾",
            account="shenjh",
            phone="13700004001",
            password_hash=hash_password(PASSWORD),
            department_id=1,
            status="active",
            must_change_password=False,
        )
    )
    db.flush()
    db.add(UserRole(user_id=4, role_id=2))
    db.execute(
        text(
            "SELECT setval(pg_get_serial_sequence('users', 'id'), "
            "COALESCE((SELECT MAX(id) FROM users), 1))"
        )
    )
    db.commit()


@pytest.fixture
def int4_env(client: TestClient, db: Session) -> Iterator[dict[str, int]]:
    """隔离库夹具：重置银行演示数据/商户表，授权并登录管理员，建合法门店与经纪人。"""
    reset_demo(db)
    reset_merchant(db)
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()
    grant_bank_permissions(db)
    grant_merchant_permissions(db)
    _ensure_sales_owner(db)
    seed_demo(db)
    client.headers["origin"] = settings.app_origin
    login(client)
    store = client.post(STORES, json={"owner_id": 4, "name": "越界探针门店"})
    assert store.status_code == 201, store.text
    store_id = store.json()["id"]
    agent = client.post(AGENTS, json={"store_id": store_id, "name": "探针经纪人"})
    assert agent.status_code == 201, agent.text
    yield {"store_id": store_id, "agent_id": agent.json()["id"]}


def test_int4_helper_boundaries() -> None:
    assert DB_ID_MAX == 2_147_483_647
    assert is_valid_db_id(1)
    assert is_valid_db_id(DB_ID_MAX)
    for bad in (0, -1, DB_ID_MAX + 1, HUGE, True, None, "1"):
        assert not is_valid_db_id(bad)


def test_bank_and_branch_path_ids_out_of_range_return_404(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    policy_payload = {"pub_rate": "1.0", "effective_from": "2026-12-18"}
    for value in INVALID_IDS:
        _assert_error(client.get(f"{BANKS}/{value}"), 404, 40410, "合作银行不存在")
        _assert_error(
            client.patch(f"{BANKS}/{value}", json={"remark": "x"}), 404, 40410, "合作银行不存在"
        )
        _assert_error(client.get(f"{BANKS}/branches/{value}"), 404, 40411, "银行机构不存在")
        _assert_error(
            client.patch(f"{BANKS}/branches/{value}", json={"remark": "x"}),
            404,
            40411,
            "银行机构不存在",
        )
        _assert_error(
            client.get(f"{BANKS}/branches/{value}/policies"), 404, 40411, "银行机构不存在"
        )
        for params in (
            {"sign_date": "2026-12-17"},
            {"sign_date": "2026-12-17", "min_loan_amount": "1"},
        ):
            _assert_error(
                client.get(f"{BANKS}/branches/{value}/policies/resolve", params=params),
                404,
                40411,
                "银行机构不存在",
            )
        # 合法费率体与空费率体都应先按路径 404，不进入费率校验或 DB 查询。
        for payload in (policy_payload, {"effective_from": "2026-12-18"}):
            _assert_error(
                client.post(f"{BANKS}/branches/{value}/policies", json=payload),
                404,
                40411,
                "银行机构不存在",
            )


def test_bank_body_reference_and_sort_order_out_of_range_return_422(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    for value in INVALID_IDS:
        message = _expected_id_message(value)
        _assert_field_error(
            client.post(f"{BANKS}/branches", json={**BRANCH_PAYLOAD, "bank_id": value}),
            "bank_id",
            message,
        )
    for value in (BIG, HUGE):
        message = _expected_id_message(value)
        _assert_field_error(
            client.post(
                f"{BANKS}/branches",
                json={
                    **BRANCH_PAYLOAD,
                    "name": f"排序越界{value}",
                    "bank_id": 1,
                    "sort_order": value,
                },
            ),
            "sort_order",
            message,
        )
        _assert_field_error(
            client.patch(f"{BANKS}/branches/1", json={"sort_order": value}),
            "sort_order",
            message,
        )


def test_branch_auto_sort_order_overflow_returns_422(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    """已有最大 sort_order 达 int4 上界时，省略 sort_order 的自动递增也不能 500。"""
    updated = client.patch(f"{BANKS}/branches/1", json={"sort_order": DB_ID_MAX})
    assert updated.status_code == 200, updated.text
    message = _expected_id_message(DB_ID_MAX + 1)
    _assert_field_error(
        client.post(f"{BANKS}/branches", json={**BRANCH_PAYLOAD, "bank_id": 1}),
        "sort_order",
        message,
    )
    # 显式给合法排序值不受最大值影响，也不应被自动递增守卫误拒。
    explicit = client.post(
        f"{BANKS}/branches",
        json={**BRANCH_PAYLOAD, "bank_id": 1, "sort_order": 0},
    )
    assert explicit.status_code == 201, explicit.text
    assert explicit.json()["sort_order"] == 0


def test_loan_officer_path_ids_out_of_range_return_404(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    for value in INVALID_IDS:
        _assert_error(client.get(f"{OFFICERS}/{value}"), 404, 40413, "信贷员不存在")
        _assert_error(
            client.patch(f"{OFFICERS}/{value}", json={"remark": "x"}), 404, 40413, "信贷员不存在"
        )


def test_loan_officer_body_branch_id_out_of_range_return_422(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    before = client.get(f"{OFFICERS}/1").json()
    for index, value in enumerate(INVALID_IDS):
        message = _expected_id_message(value)
        _assert_field_error(
            client.post(
                OFFICERS,
                json={
                    "branch_id": value,
                    "name": "越界信贷员",
                    "phone": f"1380000{index:04d}",
                },
            ),
            "branch_id",
            message,
        )
        _assert_field_error(
            client.patch(f"{OFFICERS}/1", json={"branch_id": value}), "branch_id", message
        )
    assert client.get(f"{OFFICERS}/1").json()["branch_id"] == before["branch_id"]


def test_loan_officer_filter_ids_out_of_range_return_empty_and_zero_stats(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    baseline = client.get(OFFICERS, params={"page_size": 100}).json()
    baseline_stats = client.get(f"{OFFICERS}/stats").json()
    assert baseline["total"] == 31
    assert baseline_stats["total"] == 31
    assert baseline_stats["branch_total"] == 9
    zero_stats = {key: 0 for key in baseline_stats}
    for value in INVALID_IDS:
        params_list = [
            {"branch_id": value, "bank_id": value},
            {"branch_id": value},
            {"bank_id": value},
            {"branch_id": value, "bank_id": 1},
            {"branch_id": 1, "bank_id": value},
        ]
        for params in params_list:
            body = client.get(OFFICERS, params=params).json()
            assert body["items"] == [], params
            assert body["total"] == 0, params
            stats = client.get(f"{OFFICERS}/stats", params=params)
            assert stats.status_code == 200, stats.text
            assert stats.json() == zero_stats, params

        roster = client.get(f"{BANKS}/roster", params={"bank_id": value})
        assert roster.status_code == 200, roster.text
        roster_body = roster.json()
        assert roster_body["items"] == []
        # 名册摘要口径不变（筛选只作用于 items）。
        assert roster_body["summary"]["branch_total"] == baseline_stats["branch_total"]
        assert roster_body["summary"]["bank_count"] == 9


def test_merchant_path_ids_out_of_range_return_404(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    for value in INVALID_IDS:
        _assert_error(client.get(f"{STORES}/{value}"), 404, 40421, "门店不存在")
        _assert_error(
            client.patch(f"{STORES}/{value}", json={"remark": "x"}), 404, 40421, "门店不存在"
        )
        _assert_error(client.delete(f"{STORES}/{value}"), 404, 40421, "门店不存在")
        _assert_error(client.get(f"{AGENTS}/{value}"), 404, 40422, "经纪人不存在")
        _assert_error(
            client.patch(f"{AGENTS}/{value}", json={"remark": "x"}), 404, 40422, "经纪人不存在"
        )
        _assert_error(client.delete(f"{AGENTS}/{value}"), 404, 40422, "经纪人不存在")


def test_merchant_filter_ids_out_of_range_return_empty_and_zero_export(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    store_id = int4_env["store_id"]
    assert client.get(STORES, params={"owner_id": 4}).json()["total"] == 1
    assert client.get(AGENTS, params={"store_id": store_id}).json()["total"] == 1
    for value in INVALID_IDS:
        for path, params in (
            (STORES, {"owner_id": value}),
            (AGENTS, {"store_id": value}),
            (AGENTS, {"owner_id": value}),
            (AGENTS, {"store_id": value, "owner_id": value}),
        ):
            response = client.get(path, params=params)
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["items"] == [], (path, params)
            assert body["total"] == 0, (path, params)
        for path, params in (
            (f"{STORES}/export", {"owner_id": value}),
            (f"{AGENTS}/export", {"store_id": value, "owner_id": value}),
        ):
            response = client.get(path, params=params)
            assert response.status_code == 200, response.text
            assert response.headers["x-export-rows"] == "0"
            assert len(response.content.decode("utf-8-sig").splitlines()) == 1


def test_merchant_body_reference_ids_out_of_range_return_422(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    store_id = int4_env["store_id"]
    agent_id = int4_env["agent_id"]
    for value in INVALID_IDS:
        message = _expected_id_message(value)
        _assert_field_error(
            client.post(STORES, json={"owner_id": value, "name": "越界门店"}),
            "owner_id",
            message,
        )
        _assert_field_error(
            client.patch(f"{STORES}/{store_id}", json={"owner_id": value}),
            "owner_id",
            message,
        )
        _assert_field_error(
            client.post(AGENTS, json={"store_id": value, "name": "越界经纪人"}),
            "store_id",
            message,
        )
        _assert_field_error(
            client.patch(f"{AGENTS}/{agent_id}", json={"store_id": value}),
            "store_id",
            message,
        )
    assert client.get(f"{STORES}/{store_id}").json()["owner_id"] == 4
    assert client.get(f"{AGENTS}/{agent_id}").json()["store_id"] == store_id


def test_huge_page_does_not_overflow_bigint_offset(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    baseline = client.get(OFFICERS, params={"page_size": 100}).json()
    response = client.get(OFFICERS, params={"page": HUGE})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["items"] == []
    assert body["total"] == baseline["total"]
    assert body["page"] == HUGE
    for path in (STORES, AGENTS):
        response = client.get(path, params={"page": HUGE})
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["items"] == []
        assert body["total"] == 1
        assert body["page"] == HUGE


def test_valid_nonexistent_ids_keep_existing_behavior(
    client: TestClient, int4_env: dict[str, int]
) -> None:
    store_id = int4_env["store_id"]
    agent_id = int4_env["agent_id"]
    _assert_error(client.get(f"{BANKS}/999999"), 404, 40410, "合作银行不存在")
    _assert_error(client.get(f"{BANKS}/branches/999999"), 404, 40411, "银行机构不存在")
    _assert_error(client.get(f"{OFFICERS}/999999"), 404, 40413, "信贷员不存在")
    _assert_error(client.get(f"{STORES}/999999"), 404, 40421, "门店不存在")
    _assert_error(client.get(f"{AGENTS}/999999"), 404, 40422, "经纪人不存在")

    _assert_error(
        client.post(f"{BANKS}/branches", json={**BRANCH_PAYLOAD, "bank_id": 999999}),
        404,
        40410,
        "合作银行不存在",
    )
    body = _assert_error(
        client.post(
            OFFICERS,
            json={"branch_id": 999999, "name": "不存在机构信贷员", "phone": "13800009996"},
        ),
        422,
        42216,
        "银行机构不存在",
    )
    assert body["fieldErrors"] == {"branch_id": "银行机构不存在"}
    body = _assert_error(
        client.patch(f"{OFFICERS}/1", json={"branch_id": 999999}),
        422,
        42216,
        "银行机构不存在",
    )
    assert body["fieldErrors"] == {"branch_id": "银行机构不存在"}
    body = _assert_error(
        client.post(STORES, json={"owner_id": 999999, "name": "不存在销售门店"}),
        422,
        42222,
        "所属销售不存在或不是销售角色",
    )
    assert body["fieldErrors"] == {"owner_id": "所属销售不存在或不是销售角色"}
    body = _assert_error(
        client.post(AGENTS, json={"store_id": 999999, "name": "不存在门店经纪人"}),
        422,
        42223,
        "所属门店不存在",
    )
    assert body["fieldErrors"] == {"store_id": "所属门店不存在"}
    _assert_error(
        client.patch(f"{AGENTS}/{agent_id}", json={"store_id": 999999}),
        404,
        40421,
        "门店不存在",
    )

    for path, params in (
        (OFFICERS, {"branch_id": 999999, "bank_id": 999999}),
        (f"{OFFICERS}/stats", {"branch_id": 999999, "bank_id": 999999}),
        (STORES, {"owner_id": 999999}),
        (AGENTS, {"store_id": 999999, "owner_id": 999999}),
    ):
        response = client.get(path, params=params)
        assert response.status_code == 200, response.text
        body = response.json()
        if path.endswith("/stats"):
            assert all(value == 0 for value in body.values())
        else:
            assert body["total"] == 0
            assert body["items"] == []

    # 合法已有 ID 的读接口不受守卫影响。
    assert client.get(f"{BANKS}/1").status_code == 200
    assert client.get(f"{BANKS}/branches/1").status_code == 200
    assert client.get(f"{OFFICERS}/1").status_code == 200
    assert client.get(f"{STORES}/{store_id}").status_code == 200
    assert client.get(f"{AGENTS}/{agent_id}").status_code == 200
