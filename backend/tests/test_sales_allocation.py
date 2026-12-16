"""销售人分配：财务维护、校验、锁定、审计与第二销售人只读可见性。"""

from datetime import UTC, datetime

import pytest
from sqlalchemy.orm import Session
from test_orders import (
    ORDERS,
    ORIGIN,
    _approved_order,
    _create_order,
    _grant,
    _login,
    _signed_order,
    order_env,
)

from app.core.security import hash_password
from app.models import AuditLog, MortgageOrder, Role, User, UserRole

FINANCE_PASSWORD = "Finance@12345"
ALLOCATION = "sales-allocation"
# 导入即为注册 `order_env` fixture；显式引用一次，避免仅因 lint 删除这一导入。
_ORDER_ENV_FIXTURE = order_env


@pytest.fixture
def allocation_env(request: pytest.FixtureRequest, db: Session):
    """在订单环境上增加财务与无关销售账号；用户 2 作为第二销售人候选人。"""
    base_env = request.getfixturevalue("order_env")
    db.add(Role(id=3, code="finance", name="财务", data_scope="finance", is_builtin=True))
    db.flush()
    _grant(
        db,
        3,
        (
            "order.sales_allocation.update",
            "order.case.view",
            "order.appointment.view",
            "finance.order.view",
        ),
    )
    db.add_all(
        [
            User(
                id=50,
                name="周岚",
                account="finance_alloc",
                phone="13700000050",
                password_hash=hash_password(FINANCE_PASSWORD),
                department_id=1,
                status="active",
                must_change_password=False,
            ),
            User(
                id=51,
                name="王芳",
                account="other_sales",
                phone="13700000051",
                password_hash=hash_password("Viewer@12345"),
                department_id=1,
                status="active",
                must_change_password=False,
            ),
            User(
                id=52,
                name="停用销售",
                account="inactive_sales",
                phone="13700000052",
                password_hash=hash_password("Viewer@12345"),
                department_id=1,
                status="inactive",
                must_change_password=False,
            ),
            User(
                id=53,
                name="无报单权限",
                account="no_report_user",
                phone="13700000053",
                password_hash=hash_password("Viewer@12345"),
                department_id=1,
                status="active",
                must_change_password=False,
            ),
        ]
    )
    db.flush()
    db.add_all(
        [
            UserRole(user_id=50, role_id=3),
            UserRole(user_id=51, role_id=2),
            UserRole(user_id=52, role_id=2),
        ]
    )
    db.commit()
    return {**base_env, "finance_id": 50, "other_sales_id": 51}


def _login_finance(client) -> None:
    _login(client, "finance_alloc", FINANCE_PASSWORD)


def _set_allocation(client, order_id: int, second_id: int | None, percent: str | None):
    return client.put(
        f"{ORDERS}/{order_id}/{ALLOCATION}",
        json={"secondary_sales_id": second_id, "contribution_percent": percent},
        headers=ORIGIN,
    )


def _audit_logs(db: Session, action_code: str) -> list[AuditLog]:
    db.expire_all()
    return list(
        db.query(AuditLog).filter(AuditLog.action_code == action_code).order_by(AuditLog.id).all()
    )


def test_finance_sets_and_clears_allocation_without_touching_money(
    client, allocation_env, db: Session
) -> None:
    order = _signed_order(client, allocation_env)
    assert order["sales_allocations"] == [
        {
            "sales_id": 1,
            "sales_name": "陈知行",
            "role": "primary",
            "contribution_percent": "100.00",
        }
    ]
    assert order["sales_contribution_locked_at"] is None
    before_money = {
        key: order[key]
        for key in (
            "sales_policy_amount",
            "sales_policy_side",
            "sales_policy_rate",
            "policy_snapshot",
            "finance_order_no",
        )
    }

    _login_finance(client)
    # 新权限足以读取候选人，不依赖报单或跟单办理权限。
    assert client.get(f"{ORDERS}/sales-options", headers=ORIGIN).status_code == 200

    saved = _set_allocation(client, order["id"], 2, "30.00")
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["sales_allocations"] == [
        {
            "sales_id": 1,
            "sales_name": "陈知行",
            "role": "primary",
            "contribution_percent": "70.00",
        },
        {
            "sales_id": 2,
            "sales_name": "李四",
            "role": "secondary",
            "contribution_percent": "30.00",
        },
    ]
    assert sum(float(item["contribution_percent"]) for item in body["sales_allocations"]) == 100
    assert {key: body[key] for key in before_money} == before_money
    assert body["sales_contribution_locked_at"] is None

    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.secondary_sales_id == 2
    assert stored.secondary_sales_name == "李四"
    assert stored.secondary_sales_contribution_percent is not None
    assert str(stored.secondary_sales_contribution_percent) == "30.00"

    logs = _audit_logs(db, "order.sales_allocation.update")
    assert len(logs) == 1
    assert logs[0].actor_id == allocation_env["finance_id"]
    assert logs[0].before_json["secondary_sales_id"] is None
    assert logs[0].after_json["secondary_sales_id"] == 2
    assert logs[0].after_json["secondary_sales_contribution_percent"] == "30.00"

    # 相同值重复保存幂等，不再追加审计。
    repeated = _set_allocation(client, order["id"], 2, "30.00")
    assert repeated.status_code == 200
    assert len(_audit_logs(db, "order.sales_allocation.update")) == 1

    # 读取轮询两次都走同一服务端分配模型。
    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert detail.status_code == 200
    assert detail.json()["sales_allocations"] == body["sales_allocations"]

    cleared = _set_allocation(client, order["id"], None, None)
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["sales_allocations"] == [
        {
            "sales_id": 1,
            "sales_name": "陈知行",
            "role": "primary",
            "contribution_percent": "100.00",
        }
    ]
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.secondary_sales_id is None
    assert stored.secondary_sales_name is None
    assert stored.secondary_sales_contribution_percent is None
    assert len(_audit_logs(db, "order.sales_allocation.update")) == 2


@pytest.mark.parametrize(
    "payload",
    [
        {"secondary_sales_id": 2, "contribution_percent": "0"},
        {"secondary_sales_id": 2, "contribution_percent": "100"},
        {"secondary_sales_id": 2, "contribution_percent": "33.333"},
        {"secondary_sales_id": 2, "contribution_percent": "30.00", "extra": 1},
        {"secondary_sales_id": 2},
        {"contribution_percent": "30.00"},
        {"secondary_sales_id": None, "contribution_percent": "30.00"},
    ],
)
def test_allocation_contract_rejects_invalid_payload(client, allocation_env, payload: dict) -> None:
    order = _signed_order(client, allocation_env)
    _login_finance(client)
    response = client.put(f"{ORDERS}/{order['id']}/{ALLOCATION}", json=payload, headers=ORIGIN)
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] != 0
    assert body["message"]


def test_allocation_service_rejects_self_and_ineligible_people(
    client, allocation_env, db: Session
) -> None:
    order = _signed_order(client, allocation_env)
    _login_finance(client)

    self_assignment = _set_allocation(client, order["id"], 1, "30.00")
    assert self_assignment.status_code == 422
    assert "secondary_sales_id" in self_assignment.json()["fieldErrors"]

    for candidate_id in (52, 53, 99999):
        response = _set_allocation(client, order["id"], candidate_id, "30.00")
        assert response.status_code == 422, response.text
        assert "secondary_sales_id" in response.json()["fieldErrors"]

    assert _set_allocation(client, order["id"], 2, "30.00").status_code == 200
    # 已分配的第二销售人后来停用：仍可调整比例或清除，不能新分配给不合格人员。
    db.query(User).filter(User.id == 2).update({"status": "inactive"})
    db.commit()
    adjusted = _set_allocation(client, order["id"], 2, "25.50")
    assert adjusted.status_code == 200, adjusted.text
    assert adjusted.json()["sales_allocations"][1]["contribution_percent"] == "25.50"
    assert _set_allocation(client, order["id"], None, None).status_code == 200


def test_allocation_requires_permission_and_valid_order_state(
    client, allocation_env, db: Session
) -> None:
    signed = _signed_order(client, allocation_env)
    unsigned = _create_order(client)

    # 报单人/销售没有新权限，不能调用维护接口。
    _login(client, "viewer", "Viewer@12345")
    denied = _set_allocation(client, signed["id"], 2, "30.00")
    assert denied.status_code == 403

    _login_finance(client)
    pre_sign = _set_allocation(client, unsigned["id"], 2, "30.00")
    assert pre_sign.status_code == 409
    assert "签单确认" in pre_sign.json()["message"]

    assert _set_allocation(client, signed["id"], 2, "30.00").status_code == 200
    stored = db.get(MortgageOrder, signed["id"])
    assert stored is not None
    stored.sales_contribution_locked_at = datetime.now(UTC)
    db.commit()

    locked_change = _set_allocation(client, signed["id"], 2, "20.00")
    assert locked_change.status_code == 409
    assert "锁定" in locked_change.json()["message"]
    locked_clear = _set_allocation(client, signed["id"], None, None)
    assert locked_clear.status_code == 409
    db.refresh(stored)
    assert stored.secondary_sales_id == 2
    assert str(stored.secondary_sales_contribution_percent) == "30.00"


def test_second_sales_reads_masked_order_but_cannot_write_or_see_after_clear(
    client, allocation_env, db: Session
) -> None:
    order = _signed_order(client, allocation_env)
    _login_finance(client)
    assert _set_allocation(client, order["id"], 2, "30.00").status_code == 200

    _login(client, "viewer", "Viewer@12345")
    listing = client.get(f"{ORDERS}?scope=sales", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    payload = listing.json()
    assert payload["total"] == 1
    item = payload["items"][0]
    assert item["id"] == order["id"]
    assert item["customer_name"] == "测**"
    assert item["bank_full_name"] is None
    assert item["follow_up_phone"] == "13800000000"
    assert [row["role"] for row in item["sales_allocations"]] == ["primary", "secondary"]
    stats = client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN)
    assert stats.status_code == 200
    assert stats.json()["total"] == 1
    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert detail.status_code == 200
    assert detail.json()["customer_phone"] == "138****1111"
    assert detail.json()["sales_allocations"][1]["contribution_percent"] == "30.00"

    # 只读参与人不获得任何销售写操作。
    profile_patch = client.patch(
        f"{ORDERS}/{order['id']}/sales-fields",
        json={"special_note": "第二销售人不应写入"},
        headers=ORIGIN,
    )
    assert profile_patch.status_code == 403
    cancelled = client.post(
        f"{ORDERS}/{order['id']}/cancel",
        json={"reason": "第二销售人不应取消"},
        headers=ORIGIN,
    )
    assert cancelled.status_code == 403

    # 无关销售看不到协作订单。
    _login(client, "other_sales", "Viewer@12345")
    other_listing = client.get(f"{ORDERS}?scope=sales", headers=ORIGIN)
    assert other_listing.status_code == 200
    assert other_listing.json()["total"] == 0
    assert client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN).status_code == 403

    # 清除后立即撤销第二销售人的列表、统计与详情资格。
    _login_finance(client)
    assert _set_allocation(client, order["id"], None, None).status_code == 200
    _login(client, "viewer", "Viewer@12345")
    assert client.get(f"{ORDERS}?scope=sales", headers=ORIGIN).json()["total"] == 0
    assert client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN).json()["total"] == 0
    assert client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN).status_code == 403

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.secondary_sales_id is None


def test_second_sales_pending_confirm_counts_and_filter_stay_primary_only(
    client, allocation_env
) -> None:
    order = _approved_order(client, allocation_env)
    _login_finance(client)
    assert _set_allocation(client, order["id"], 2, "30.00").status_code == 200

    _login(client, "viewer", "Viewer@12345")
    stats = client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN)
    assert stats.status_code == 200
    body = stats.json()
    # 总览计入协作订单，但“待我确认”只归当前报单人。
    assert body["total"] == 1
    assert body["pending_confirm"] == 0
    assert body["pending_confirm_only"] == 0
    assert body["rejected_confirm"] == 0
    pending = client.get(f"{ORDERS}?scope=sales&needs_confirm=true", headers=ORIGIN)
    assert pending.status_code == 200
    assert pending.json()["total"] == 0
