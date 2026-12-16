"""046 销售人分配回归测试：422 字段定位、比例边界、第二销售人写边界与代确认口径。"""

import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session
from test_orders import (
    ORDERS,
    ORIGIN,
    _approval_payload,
    _create_order,
    _disbursed_order,
    _dispatch,
    _login,
    _sign_payload,
    _signed_order,
    _store_with_agent,
    order_env,
)
from test_sales_allocation import (
    _audit_logs,
    _login_finance,
    _set_allocation,
)
from test_sales_allocation import (
    allocation_env as _allocation_env_fixture,
)

from app.models import MortgageOrder, Role, RolePermission, User, UserRole

# 导入即为注册 `order_env`/`allocation_env` fixture；显式引用一次，避免仅因 lint
# 删除导入（pytest 按函数原名注册 fixture，此处别名仅用于避开 F811）。
_ORDER_ENV_FIXTURE = order_env
_ALLOCATION_ENV_FIXTURE = _allocation_env_fixture
VIEWER_PASSWORD = "Viewer@12345"
ALLOCATION_ACTIONS = "order.sales_allocation.update"


@pytest.fixture
def review_env(request: pytest.FixtureRequest) -> dict:
    """复用 `allocation_env`（财务 + 候选人 + 停用/无辜员工）测试环境。"""
    return request.getfixturevalue("_allocation_env_fixture")


def _stored_order(db: Session, order_id: int) -> MortgageOrder:
    db.expire_all()
    stored = db.get(MortgageOrder, order_id)
    assert stored is not None
    return stored


def test_pair_mismatch_returns_field_errors_without_writing(
    client, review_env, db: Session
) -> None:
    """显式传 null 的半套目标状态也必须落到 contribution_percent 字段错误。"""
    order = _signed_order(client, review_env)
    _login_finance(client)

    for payload in (
        {"secondary_sales_id": None, "contribution_percent": "30.00"},
        {"secondary_sales_id": 2, "contribution_percent": None},
    ):
        response = client.put(
            f"{ORDERS}/{order['id']}/sales-allocation", json=payload, headers=ORIGIN
        )
        assert response.status_code == 422, response.text
        body = response.json()
        expected = "第二销售人和贡献比例必须同时填写或同时为空"
        assert body["code"] != 0
        assert body["message"] == expected
        assert body["fieldErrors"] == {"contribution_percent": expected}
        assert body["detail"][0]["loc"] == ["body", "contribution_percent"]

    stored = _stored_order(db, order["id"])
    assert stored.secondary_sales_id is None
    assert stored.secondary_sales_contribution_percent is None
    assert _audit_logs(db, ALLOCATION_ACTIONS) == []


def test_missing_and_extra_fields_map_to_controls(client, review_env) -> None:
    order = _signed_order(client, review_env)
    _login_finance(client)

    cases = (
        ({"secondary_sales_id": 2}, "contribution_percent"),
        ({"contribution_percent": "30.00"}, "secondary_sales_id"),
        (
            {"secondary_sales_id": 2, "contribution_percent": "30.00", "extra": 1},
            "extra",
        ),
    )
    for payload, field in cases:
        response = client.put(
            f"{ORDERS}/{order['id']}/sales-allocation", json=payload, headers=ORIGIN
        )
        assert response.status_code == 422, response.text
        body = response.json()
        assert body["code"] != 0
        assert body["message"]
        assert field in body["fieldErrors"], body


def test_percent_boundaries_roundtrip_and_primary_remainder(
    client, review_env, db: Session
) -> None:
    """0.01/99.99 边界与一位小数输入；报单人比例始终由服务端取剩余并保留两位。"""
    order = _signed_order(client, review_env)
    _login_finance(client)

    cases = (
        ("0.01", "99.99", "0.01"),
        ("99.99", "0.01", "99.99"),
        ("25.5", "74.50", "25.50"),
        ("33.33", "66.67", "33.33"),
    )
    for raw, primary, secondary in cases:
        response = _set_allocation(client, order["id"], 2, raw)
        assert response.status_code == 200, response.text
        allocations = response.json()["sales_allocations"]
        assert [item["role"] for item in allocations] == ["primary", "secondary"]
        assert allocations[0]["contribution_percent"] == primary
        assert allocations[1]["contribution_percent"] == secondary

    for bad in ("0", "0.00", "100", "100.00", "-1", "0.001", "33.333", "abc", ""):
        response = _set_allocation(client, order["id"], 2, bad)
        assert response.status_code == 422, f"{bad}: {response.text}"
        assert "contribution_percent" in response.json()["fieldErrors"]

    # 越界请求不得覆盖上一个合法值。
    stored = _stored_order(db, order["id"])
    assert str(stored.secondary_sales_contribution_percent) == "33.33"


def test_existing_secondary_losing_report_permission_keeps_adjustable(
    client, review_env, db: Session
) -> None:
    """已分配者后来失去报单权限：可调整/清除，但不得新分配给不合格员工。"""
    order = _signed_order(client, review_env)
    _login_finance(client)
    assert _set_allocation(client, order["id"], 2, "30.00").status_code == 200

    db.execute(
        delete(RolePermission).where(
            RolePermission.role_id == 2,
            RolePermission.permission_key == "order.appointment.create",
        )
    )
    db.commit()

    adjusted = _set_allocation(client, order["id"], 2, "20.00")
    assert adjusted.status_code == 200, adjusted.text
    assert adjusted.json()["sales_allocations"][1]["contribution_percent"] == "20.00"

    replaced = _set_allocation(client, order["id"], 51, "10.00")
    assert replaced.status_code == 422, replaced.text
    assert "secondary_sales_id" in replaced.json()["fieldErrors"]

    cleared = _set_allocation(client, order["id"], None, None)
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["sales_allocations"][0]["contribution_percent"] == "100.00"


def test_second_salesperson_blocked_from_remaining_write_paths(client, review_env) -> None:
    """第二销售人只读：业务确认、取消、结算、账本、过户维护、附件上传与分配维护全部 403。"""
    order = _approved_order_for_review(client, review_env)
    _login_finance(client)
    assert _set_allocation(client, order["id"], 2, "30.00").status_code == 200

    _login(client, "viewer", VIEWER_PASSWORD)
    order_id = order["id"]
    assert client.get(f"{ORDERS}/{order_id}", headers=ORIGIN).status_code == 200
    allocations = client.get(f"{ORDERS}/{order_id}", headers=ORIGIN).json()["sales_allocations"]
    assert [item["role"] for item in allocations] == ["primary", "secondary"]

    ledger_list = client.get(f"{ORDERS}/merchant-ledgers", headers=ORIGIN)
    assert ledger_list.status_code == 200, ledger_list.text
    assert ledger_list.json()["total"] == 0

    checks = (
        (
            "business-confirm",
            client.post(
                f"{ORDERS}/{order_id}/business-confirm",
                json={"result": "confirmed"},
                headers=ORIGIN,
            ),
        ),
        (
            "cancel",
            client.post(
                f"{ORDERS}/{order_id}/cancel",
                json={"reason": "越权取消"},
                headers=ORIGIN,
            ),
        ),
        (
            "personal-settlement",
            client.post(f"{ORDERS}/{order_id}/personal-settlement", headers=ORIGIN),
        ),
        (
            "sales-fields",
            client.patch(
                f"{ORDERS}/{order_id}/sales-fields",
                json={"special_note": "第二销售人不应写入"},
                headers=ORIGIN,
            ),
        ),
        (
            "merchant-ledger:read",
            client.get(f"{ORDERS}/{order_id}/merchant-ledger", headers=ORIGIN),
        ),
        (
            "merchant-ledger:write",
            client.put(
                f"{ORDERS}/{order_id}/merchant-ledger",
                json={"points_rate": "1.000"},
                headers=ORIGIN,
            ),
        ),
        (
            "transfer-maintenance",
            client.put(
                f"{ORDERS}/{order_id}/transfer-maintenance/transfer",
                json={"date": "2026-12-16"},
                headers=ORIGIN,
            ),
        ),
        ("sales-allocation", _set_allocation(client, order_id, 2, "20.00")),
        (
            "attachment-upload",
            client.post(
                f"{ORDERS}/{order_id}/attachments",
                files={"file": ("fake.png", b"\x89PNG\r\n\x1a\n" + b"0" * 32, "image/png")},
                data={"stage": "dispatch", "category": "id_card"},
                headers=ORIGIN,
            ),
        ),
    )
    for label, response in checks:
        assert response.status_code == 403, f"{label}: {response.status_code} {response.text}"

    # 越权尝试全部失败后订单仍停留待确认，分配未被改动。
    _login_finance(client)
    detail = client.get(f"{ORDERS}/{order_id}", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    assert detail.json()["business_confirm"] == "pending"
    assert detail.json()["sales_allocations"][1]["contribution_percent"] == "30.00"


def _approved_order_for_review(client, env: dict) -> dict:
    """当前登录人（管理员/报单人）建单并登记审批通过，供只读/代确认用例使用。"""
    order = _signed_order(client, env)
    response = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_admin_with_case_update_can_still_business_confirm_others_order(
    client, review_env, db: Session
) -> None:
    """后端业务确认口径：报单人本人或 order.case.update 持有人；运营/管理员可代确认。"""
    store, agent = _store_with_agent(db, 2, "代确认测试门店", "代确认测试经纪人")
    order = _create_order(client, sales_id=2, store_id=store.id, agent_id=agent.id)
    assert order["sales_id"] == 2
    _dispatch(client, order["id"], review_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(store_id=store.id, agent_id=agent.id),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    assert signed.json()["sales_id"] == 2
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
    assert confirmed.json()["business_confirm"] == "confirmed"
    assert confirmed.json()["business_confirmed_by_name"] == "陈知行"


def test_done_order_unlocked_allocation_is_still_editable(client, review_env) -> None:
    """已完结但未锁定仍可维护；锁定后才拒绝。"""
    order = _disbursed_order(client, review_env, confirm=True)
    completed = client.post(f"{ORDERS}/{order['id']}/complete", headers=ORIGIN)
    assert completed.status_code == 200, completed.text
    assert completed.json()["stage"] == "done"

    _login_finance(client)
    saved = _set_allocation(client, order["id"], 2, "12.50")
    assert saved.status_code == 200, saved.text
    assert saved.json()["sales_allocations"][0]["contribution_percent"] == "87.50"
    assert saved.json()["sales_allocations"][1]["contribution_percent"] == "12.50"


def test_custom_role_can_be_granted_sales_allocation_update(
    client, review_env, db: Session
) -> None:
    """管理员可通过角色矩阵把新权限授予自定义角色并生效；不得写入不可授予的 .view 键。"""
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.add(
        Role(id=20, code="sales_supervisor", name="销售主管", data_scope="self", is_builtin=False)
    )
    db.add(RolePermission(role_id=1, permission_key="system.role.update"))
    db.commit()
    _login(client)

    # 角色矩阵只应提交可授予键；后端不得为只能编辑的资源自动补不可授予的 .view。
    granted_payload = {
        "granted_keys": ["order.sales_allocation.update", "order.appointment.view"],
        "data_scope": "self",
    }
    saved = client.put("/api/v1/roles/20/permissions", json=granted_payload, headers=ORIGIN)
    assert saved.status_code == 200, saved.text
    granted = {item["key"] for item in saved.json()["permissions"] if item["granted"]}
    assert granted == {"order.sales_allocation.update", "order.appointment.view"}
    stored = set(
        db.scalars(select(RolePermission.permission_key).where(RolePermission.role_id == 20))
    )
    assert stored == {"order.sales_allocation.update", "order.appointment.view"}

    # 不适用键仍按原规则拒绝（前端旧逻辑会误带 order.sales_allocation.view）。
    rejected = client.put(
        "/api/v1/roles/20/permissions",
        json={
            "granted_keys": ["order.sales_allocation.update", "order.sales_allocation.view"],
            "data_scope": "self",
        },
        headers=ORIGIN,
    )
    assert rejected.status_code == 422, rejected.text
    assert "order.sales_allocation.view" in rejected.json()["fieldErrors"]["granted_keys"]

    # 授权立即生效：被授予自定义角色的员工可读取候选并维护分配。
    db.add(UserRole(user_id=53, role_id=20))
    db.commit()
    _login(client, "no_report_user", VIEWER_PASSWORD)
    order = _signed_order_as_admin(client, review_env)
    _login(client, "no_report_user", VIEWER_PASSWORD)
    assert client.get(f"{ORDERS}/sales-options", headers=ORIGIN).status_code == 200
    saved_allocation = _set_allocation(client, order["id"], 2, "30.00")
    assert saved_allocation.status_code == 200, saved_allocation.text


def _signed_order_as_admin(client, env: dict) -> dict:
    """管理员建单并签单，返回可维护分配的订单；调用前需为管理员登录态。"""
    _login(client)
    return _signed_order(client, env)


def test_second_sales_cannot_probe_masked_customer_name_via_keyword(client, review_env) -> None:
    """脱敏视图：第二销售人不得用完整客户姓名做关键词反查/确认协作单；单号与经纪人仍可搜索。"""
    order = _approved_order_for_review(client, review_env)
    _login_finance(client)
    assert _set_allocation(client, order["id"], 2, "30.00").status_code == 200

    _login(client, "viewer", VIEWER_PASSWORD)
    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    masked_name = detail.json()["customer_name"]
    assert masked_name and "*" in masked_name and masked_name != "测试客户甲"

    probe = client.get(ORDERS, params={"scope": "sales", "keyword": "测试客户甲"}, headers=ORIGIN)
    assert probe.status_code == 200, probe.text
    assert probe.json()["total"] == 0
    # 纯销售角色不带 scope 时后端也自动收窄为销售视图，同样不得反查姓名。
    probe_default = client.get(ORDERS, params={"keyword": "测试客户甲"}, headers=ORIGIN)
    assert probe_default.status_code == 200, probe_default.text
    assert probe_default.json()["total"] == 0

    by_order_no = client.get(
        ORDERS, params={"scope": "sales", "keyword": order["order_no"]}, headers=ORIGIN
    )
    assert by_order_no.status_code == 200, by_order_no.text
    assert [item["id"] for item in by_order_no.json()["items"]] == [order["id"]]

    by_agent = client.get(
        ORDERS, params={"scope": "sales", "keyword": order["agent_name"]}, headers=ORIGIN
    )
    assert [item["id"] for item in by_agent.json()["items"]] == [order["id"]]

    # 报单人本人（全量视图与强制 sales 视图）与财务全量视图的姓名搜索不受影响。
    _login(client)
    primary = client.get(ORDERS, params={"keyword": "测试客户甲"}, headers=ORIGIN)
    assert primary.json()["total"] == 1
    primary_sales_scope = client.get(
        ORDERS, params={"scope": "sales", "keyword": "测试客户甲"}, headers=ORIGIN
    )
    assert primary_sales_scope.status_code == 200, primary_sales_scope.text
    assert [item["id"] for item in primary_sales_scope.json()["items"]] == [order["id"]]
    _login_finance(client)
    finance = client.get(ORDERS, params={"scope": "all", "keyword": "测试客户甲"}, headers=ORIGIN)
    assert finance.status_code == 200, finance.text
    assert finance.json()["total"] == 1
