"""032 小程序订单后端契约测试：商户账本、个人结算、政策裁剪视图、phase/stats、跟单 scope。

测试数据全部为虚构客户与机构，禁止真实 PII。
"""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models import (
    Bank,
    BankBranch,
    BankPolicyRateTier,
    BankPolicyVersion,
    LoanOfficer,
    MerchantAgent,
    MerchantStore,
    MortgageOrder,
    OrderAttachment,
    OrderMerchantLedger,
    OrderTransferMaintenance,
    Role,
    RolePermission,
    User,
    UserRole,
)

ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"
ORDERS = "/api/v1/orders"
BANKS = "/api/v1/banks"

TODAY = date.today()

ORDER_PERMISSIONS = (
    "order.case.view",
    "order.case.update",
    "order.appointment.view",
    "order.appointment.create",
    "order.appointment.update",
    "order.dispatch.update",
)
SALES_PERMISSIONS = (
    "order.appointment.view",
    "order.appointment.create",
    "order.appointment.update",
)
OPS_PERMISSIONS = (
    "order.dispatch.view",
    "order.dispatch.update",
    "order.case.view",
    "order.case.update",
)


def _grant(db: Session, role_id: int, keys: tuple[str, ...]) -> None:
    existing = set(
        db.scalars(select(RolePermission.permission_key).where(RolePermission.role_id == role_id))
    )
    db.add_all(
        [RolePermission(role_id=role_id, permission_key=key) for key in keys if key not in existing]
    )
    db.commit()


def _login(client, account: str = "admin", password: str = "Admin@12345") -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


@pytest.fixture
def env(client, db: Session):
    """订单权限 + 跟单角色 + 假银行/支行/信贷员/政策/门店。"""
    db.execute(update(User).where(User.id.in_([1, 2])).values(must_change_password=False))
    db.commit()
    _grant(db, 1, ORDER_PERMISSIONS)
    _grant(db, 2, SALES_PERMISSIONS)

    ops_role = Role(id=3, code="operations", name="跟单", data_scope="self_store", is_builtin=True)
    db.add(ops_role)
    db.flush()
    db.add_all([RolePermission(role_id=3, permission_key=key) for key in OPS_PERMISSIONS])
    db.flush()
    users = ((3, "跟单甲", "ops1"), (4, "跟单乙", "ops2"), (5, "销售乙", "sales2"))
    for user_id, name, account in users:
        role_id = 3 if user_id in (3, 4) else 2
        db.add(
            User(
                id=user_id,
                name=name,
                account=account,
                phone=f"1390000{user_id:04d}",
                password_hash=hash_password("Ops@12345"),
                department_id=1,
                status="active",
                must_change_password=False,
            )
        )
        db.flush()
        db.add(UserRole(user_id=user_id, role_id=role_id))
    db.commit()

    suffix = uuid4().hex[:6]
    bank = Bank(name=f"测试按揭银行{suffix}", short_name=f"测{suffix}", status="active")
    db.add(bank)
    db.flush()
    branch = BankBranch(
        bank_id=bank.id,
        name="测试支行",
        full_name=f"测试按揭银行{suffix}测试支行",
        level="branch",
        city="上海",
        district="浦东新区",
        phone="021-00000000",
        status="active",
    )
    db.add(branch)
    db.flush()
    officer = LoanOfficer(
        branch_id=branch.id, name="测试信贷员", phone="13800009999", status="active"
    )
    policy = BankPolicyVersion(
        branch_id=branch.id,
        version_no=3,
        pub_rate=Decimal("6.800"),
        pri_rate=Decimal("6.500"),
        company_pub_rate=Decimal("6.900"),
        company_pri_rate=Decimal("6.100"),
        company_sub_rate=Decimal("6.300"),
        stage_mode="amount",
        stage_value=Decimal("300.00"),
        stage_note="测试阶段政策",
        special_mode="ratio",
        special_value=Decimal("0.5"),
        special_note="测试特别政策",
        effective_from=TODAY - timedelta(days=30),
        is_current=True,
    )
    admin_store = MerchantStore(owner_id=1, name=f"管理门店{suffix}", status="active")
    sales_store = MerchantStore(owner_id=2, name=f"销售门店{suffix}", status="active")
    db.add_all([officer, policy, admin_store, sales_store])
    db.flush()
    admin_agent = MerchantAgent(
        store_id=admin_store.id, name="管理经纪人", phone="13800007777", status="active"
    )
    sales_agent = MerchantAgent(
        store_id=sales_store.id, name="销售经纪人", phone="13800006666", status="active"
    )
    db.add_all([admin_agent, sales_agent])
    db.commit()
    client.headers["origin"] = settings.app_origin
    _login(client)
    yield {
        "db": db,
        "branch_id": branch.id,
        "officer_id": officer.id,
        "policy_id": policy.id,
        "bank_short_name": bank.short_name,
        "store_id": admin_store.id,
        "agent_id": admin_agent.id,
        "sales_store_id": sales_store.id,
        "sales_agent_id": sales_agent.id,
    }


def _order_payload(**overrides) -> dict:
    data = {
        "appointment_date": TODAY.isoformat(),
        "appointment_time": "14:30",
        "appointment_address": "上海市浦东新区测试路 1 号",
        "customer_name": "测试客户甲",
        "customer_phone": "13800001111",
        "customer_id_card": "310101199001011234",
        "marriage": "已婚",
        "work_type": "上班族",
        "store_name": "测试门店",
        "agent_name": "测试经纪人",
        "contract_amount": "3000000.00",
        "loan_method": "商贷",
        "loan_amount": "2000000.00",
        "commercial_loan_amount": "2000000.00",
        "loan_count": "首套",
        "multi_child": False,
        "special_note": "演示假数据",
    }
    data.update(overrides)
    return data


def _create_order(client, env: dict, **overrides) -> dict:
    payload = _order_payload(store_id=env["store_id"], agent_id=env["agent_id"])
    payload.update(overrides)
    response = client.post(ORDERS, json=payload, headers=ORIGIN)
    assert response.status_code == 201, response.text
    return response.json()


def _dispatch_payload(env: dict, **overrides) -> dict:
    data = {
        "bank_branch_id": env["branch_id"],
        "officer_id": env["officer_id"],
        "follow_up_id": 1,
        "appointment_date": TODAY.isoformat(),
        "appointment_time": "09:30",
        "appointment_address": "上海市浦东新区测试路 1 号",
        "supervision": "不监管",
    }
    data.update(overrides)
    return data


def _dispatch(client, env: dict, order_id: int, **overrides) -> dict:
    response = client.patch(
        f"{ORDERS}/{order_id}/dispatch",
        json=_dispatch_payload(env, **overrides),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _sign_payload(**overrides) -> dict:
    data = {
        "sign_date": TODAY.isoformat(),
        "sign_address": "测试路 1 号测试大厦",
        "property_address": "上海市浦东新区测试路 1 号 101 室",
        "loan_method": "商贷",
        "loan_amount": "2000000.00",
        "commercial_loan_amount": "2000000.00",
        "loan_count": "首套",
        "customer_name": "测试客户甲",
        "sales_policy_side": "pri",
        "sales_stage_applied": False,
        "sales_special_applied": False,
        "supervision": "不监管",
        "has_cost": False,
        "cost_amount": "0",
    }
    data.update(overrides)
    return data


def _sign(client, env: dict, order_id: int) -> dict:
    response = client.post(
        f"{ORDERS}/{order_id}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert response.status_code == 200, response.text
    return response.json()


def _approval_payload(**overrides) -> dict:
    data = {
        "approval_date": TODAY.isoformat(),
        "approval_result": "approved",
        "approval_bank_name": "测试按揭银行",
        "approval_amount": "2000000.00",
        "approval_commercial_amount": "2000000.00",
        "disbursement_condition": "收件收据放款",
    }
    data.update(overrides)
    return data


def _approve(client, env: dict, order_id: int, **overrides) -> dict:
    response = client.post(
        f"{ORDERS}/{order_id}/approval", json=_approval_payload(**overrides), headers=ORIGIN
    )
    assert response.status_code == 200, response.text
    return response.json()


def _business_confirm(client, order_id: int) -> dict:
    response = client.post(
        f"{ORDERS}/{order_id}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _disburse(client, env: dict, order_id: int, *, commercial: str = "2000000.00") -> dict:
    response = client.post(
        f"{ORDERS}/{order_id}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": commercial,
            "disbursement_commercial_amount": commercial,
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _disbursed_order(client, env: dict, **overrides) -> dict:
    order = _create_order(client, env, **overrides)
    _dispatch(client, env, order["id"])
    _sign(client, env, order["id"])
    _approve(client, env, order["id"])
    _business_confirm(client, order["id"])
    return _disburse(client, env, order["id"])


def test_create_order_requires_appointment_address(client, env):
    """064：三端共用 OrderCreate，报单签单地址必填（小程序同批拦截 + 后端兜底）。"""
    payload = _order_payload(store_id=env["store_id"], agent_id=env["agent_id"])
    payload.pop("appointment_address")
    response = client.post(ORDERS, json=payload, headers=ORIGIN)
    assert response.status_code == 422, response.text
    assert response.json()["code"] == 42201
    assert response.json()["fieldErrors"]["appointment_address"] == "该字段为必填项"


# ---------------------------------------------------------------- 商户账本


def test_merchant_ledger_formula_payment_and_logs(client, env):
    order = _create_order(client, env)
    ledger_url = f"{ORDERS}/{order['id']}/merchant-ledger"

    empty = client.get(ledger_url, headers=ORIGIN)
    assert empty.status_code == 200, empty.text
    assert empty.json()["has_policy"] is False
    assert Decimal(empty.json()["payable"]) == Decimal("0")

    saved = client.put(
        ledger_url,
        json={
            "points_rate": "2.0",
            "stage_enabled": True,
            "stage_amount": "300.00",
            "special_enabled": True,
            "special_amount": "50.00",
            "adjust_direction": "increase",
            "adjust_amount": "100.00",
        },
        headers=ORIGIN,
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    # 2,000,000 × 2‰ = 4,000；+300 +50 +100 = 4,450
    assert Decimal(body["payable"]) == Decimal("4450.00")
    assert Decimal(body["paid"]) == Decimal("0")
    assert Decimal(body["unpaid"]) == Decimal("4450.00")
    assert body["payment_status"] == "未支付"
    assert body["logs"][-1]["action"] == "新建报单时填写"

    updated = client.put(
        ledger_url,
        json={
            "points_rate": "2.5",
            "stage_enabled": False,
            "stage_amount": "999.00",
            "special_enabled": False,
            "special_amount": "999.00",
            "adjust_direction": "none",
            "adjust_amount": "999.00",
        },
        headers=ORIGIN,
    )
    assert updated.status_code == 200, updated.text
    # 2,000,000 × 2.5‰ = 5,000；未启用阶段/特别与 none 方向金额均归零
    assert Decimal(updated.json()["payable"]) == Decimal("5000.00")
    assert updated.json()["logs"][-1]["action"] == "修改商户政策"

    def ledger_updated_at():
        env["db"].expire_all()
        value = env["db"].scalar(
            select(OrderMerchantLedger.updated_at).where(
                OrderMerchantLedger.order_id == order["id"]
            )
        )
        assert value is not None
        return value

    # 报告观察项：新增支付流水后账本 updated_at 同步刷新（DB 精度，不受响应秒级截断影响）。
    before_payment = ledger_updated_at()
    partial = client.post(
        f"{ledger_url}/payments",
        json={"pay_date": TODAY.isoformat(), "amount": "1000.00"},
        headers=ORIGIN,
    )
    assert partial.status_code == 201, partial.text
    assert Decimal(partial.json()["paid"]) == Decimal("1000.00")
    assert Decimal(partial.json()["unpaid"]) == Decimal("4000.00")
    assert partial.json()["payment_status"] == "部分支付"
    assert partial.json()["logs"][-1]["action"] == "添加支付"
    after_first_payment = ledger_updated_at()
    assert after_first_payment > before_payment

    paid = client.post(
        f"{ledger_url}/payments",
        json={"pay_date": TODAY.isoformat(), "amount": "4000.00"},
        headers=ORIGIN,
    )
    assert paid.status_code == 201, paid.text
    assert Decimal(paid.json()["unpaid"]) == Decimal("0")
    assert paid.json()["payment_status"] == "已付清"
    assert len(paid.json()["payments"]) == 2
    assert ledger_updated_at() > after_first_payment

    overpay = client.post(
        f"{ledger_url}/payments",
        json={"pay_date": TODAY.isoformat(), "amount": "0.01"},
        headers=ORIGIN,
    )
    assert overpay.status_code == 422
    assert overpay.json()["code"] == 42249
    assert "amount" in overpay.json()["fieldErrors"]

    zero = client.post(
        f"{ledger_url}/payments",
        json={"pay_date": TODAY.isoformat(), "amount": "0"},
        headers=ORIGIN,
    )
    assert zero.status_code == 422

    three_decimals = client.post(
        f"{ledger_url}/payments",
        json={"pay_date": TODAY.isoformat(), "amount": "1.234"},
        headers=ORIGIN,
    )
    assert three_decimals.status_code == 422
    assert "amount" in three_decimals.json()["fieldErrors"]

    # 032 §5.9-3：支付日期禁止未来；后端不能只靠前端置灰。
    future = client.post(
        f"{ledger_url}/payments",
        json={"pay_date": (TODAY + timedelta(days=1)).isoformat(), "amount": "1.00"},
        headers=ORIGIN,
    )
    assert future.status_code == 422
    assert future.json()["code"] == 42251
    assert future.json()["fieldErrors"]["pay_date"] == "日期不能选以后"


def test_merchant_ledger_rounding_half_up(client, env):
    order = _create_order(client, env, loan_amount="1000.00", commercial_loan_amount="1000.00")
    response = client.put(
        f"{ORDERS}/{order['id']}/merchant-ledger",
        json={"points_rate": "0.005"},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    # 1000 × 0.005‰ ÷ 1000 = 0.005 元 → ROUND_HALF_UP 到分 = 0.01
    assert Decimal(response.json()["payable"]) == Decimal("0.01")


def test_merchant_ledger_recomputes_after_disbursement(client, env):
    order = _create_order(client, env)
    url = f"{ORDERS}/{order['id']}/merchant-ledger"
    client.put(url, json={"points_rate": "2.0"}, headers=ORIGIN)
    assert Decimal(client.get(url, headers=ORIGIN).json()["payable"]) == Decimal("4000.00")

    _dispatch(client, env, order["id"])
    _sign(client, env, order["id"])
    _approve(client, env, order["id"])
    _business_confirm(client, order["id"])
    _disburse(client, env, order["id"], commercial="1500000.00")

    after = client.get(url, headers=ORIGIN)
    assert after.status_code == 200, after.text
    # 放款后基数改为实际放款商贷额 1,500,000 × 2‰ = 3,000
    assert Decimal(after.json()["payable"]) == Decimal("3000.00")


def test_merchant_ledger_confirm_action_and_owner_only(client, env):
    order = _create_order(client, env)
    _dispatch(client, env, order["id"])
    _sign(client, env, order["id"])
    _approve(client, env, order["id"])

    saved = client.put(
        f"{ORDERS}/{order['id']}/merchant-ledger",
        json={"points_rate": "1.0"},
        headers=ORIGIN,
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["logs"][-1]["action"] == "确认时填商户政策"

    _login(client, "viewer", "Viewer@12345")
    assert client.get(f"{ORDERS}/{order['id']}/merchant-ledger", headers=ORIGIN).status_code == 403
    assert (
        client.put(
            f"{ORDERS}/{order['id']}/merchant-ledger",
            json={"points_rate": "1.0"},
            headers=ORIGIN,
        ).status_code
        == 403
    )


# ---------------------------------------------------------------- 商户账本列表（去 N+1）


LEDGERS = f"{ORDERS}/merchant-ledgers"


def _set_ledger_updated_at(db: Session, order_id: int, moment: datetime) -> None:
    """列表按 ledger.updated_at 倒序，测试里固定时间避免请求间隔带来的不确定性。"""
    db.execute(
        update(OrderMerchantLedger)
        .where(OrderMerchantLedger.order_id == order_id)
        .values(updated_at=moment)
    )
    db.commit()


def test_merchant_ledger_list_sorted_paginated_with_full_summary(client, env):
    first = _create_order(client, env)
    second = _create_order(client, env, customer_name="测试客户乙")
    third = _create_order(client, env, customer_name="测试客户丙")
    _create_order(client, env, customer_name="测试客户丁")  # 无账本单不出现
    _dispatch(client, env, first["id"])

    for order, points in ((first, "2.0"), (second, "2.5"), (third, "3.0")):
        saved = client.put(
            f"{ORDERS}/{order['id']}/merchant-ledger",
            json={"points_rate": points},
            headers=ORIGIN,
        )
        assert saved.status_code == 200, saved.text

    settled = client.post(
        f"{ORDERS}/{second['id']}/merchant-ledger/payments",
        json={"pay_date": TODAY.isoformat(), "amount": "5000.00"},
        headers=ORIGIN,
    )
    assert settled.status_code == 201, settled.text
    assert settled.json()["payment_status"] == "已付清"
    partial = client.post(
        f"{ORDERS}/{third['id']}/merchant-ledger/payments",
        json={"pay_date": TODAY.isoformat(), "amount": "1000.00"},
        headers=ORIGIN,
    )
    assert partial.status_code == 201, partial.text
    assert partial.json()["payment_status"] == "部分支付"

    db = env["db"]
    _set_ledger_updated_at(db, first["id"], datetime(2026, 12, 1, tzinfo=UTC))
    _set_ledger_updated_at(db, second["id"], datetime(2026, 12, 2, tzinfo=UTC))
    _set_ledger_updated_at(db, third["id"], datetime(2026, 12, 3, tzinfo=UTC))

    page_one = client.get(f"{LEDGERS}?page=1&page_size=2", headers=ORIGIN)
    assert page_one.status_code == 200, page_one.text
    body = page_one.json()
    assert body["total"] == 3
    assert body["page"] == 1 and body["page_size"] == 2
    # 按账本更新时间倒序；无账本单不出现
    assert [item["order_id"] for item in body["items"]] == [third["id"], second["id"]]
    # summary 恒为全量口径：4000 + 5000 + 6000 应付，5000 + 1000 已付
    assert body["summary"] == {
        "payable": "15000.00",
        "paid": "6000.00",
        "unpaid": "9000.00",
        "count": 3,
        "paid_count": 1,
        "partial_count": 1,
        "unpaid_count": 1,
    }

    page_two = client.get(f"{LEDGERS}?page=2&page_size=2", headers=ORIGIN)
    assert page_two.status_code == 200, page_two.text
    second_page = page_two.json()
    assert [item["order_id"] for item in second_page["items"]] == [first["id"]]
    assert second_page["summary"] == body["summary"]
    assert client.get(f"{LEDGERS}?page=3&page_size=2", headers=ORIGIN).json()["items"] == []

    item = second_page["items"][0]
    assert item["customer_name"] == "测**"  # 销售视图脱敏
    assert item["order_no"] is None
    assert item["store_name"] is not None
    assert item["bank_short_name"] == env["bank_short_name"]  # 派单后机构简称随单快照
    assert item["loan_method"] == "商贷"
    assert item["commercial_loan_amount"] == "2000000.00"
    assert item["stage"] == "sign"
    assert item["approval_result"] == "pending"
    assert item["business_confirm"] == "pending"
    assert item["approval_date"] is None
    assert item["disbursement_date"] is None
    assert item["updated_at"].startswith("2026-12-01T")
    # 内嵌账本与单账详情同口径（§6.3：2,000,000 × 2‰ ÷ 1000 = 4,000）
    ledger = item["ledger"]
    assert ledger["order_id"] == first["id"]
    assert ledger["payable"] == "4000.00"
    assert Decimal(ledger["paid"]) == Decimal("0")
    assert ledger["unpaid"] == "4000.00"
    assert ledger["payment_status"] == "未支付"
    assert ledger["has_policy"] is True
    assert ledger["payments"] == []
    assert [log["action"] for log in ledger["logs"]] == ["新建报单时填写"]


def test_merchant_ledger_list_excludes_other_sales_ledgers(client, env):
    admin_order = _create_order(client, env)
    admin_ledger = client.put(
        f"{ORDERS}/{admin_order['id']}/merchant-ledger",
        json={"points_rate": "2.0"},
        headers=ORIGIN,
    )
    assert admin_ledger.status_code == 200, admin_ledger.text

    _login(client, "viewer", "Viewer@12345")
    viewer_order = _create_order(
        client, env, store_id=env["sales_store_id"], agent_id=env["sales_agent_id"]
    )
    viewer_ledger = client.put(
        f"{ORDERS}/{viewer_order['id']}/merchant-ledger",
        json={"points_rate": "1.0"},
        headers=ORIGIN,
    )
    assert viewer_ledger.status_code == 200, viewer_ledger.text

    mine = client.get(LEDGERS, headers=ORIGIN)
    assert mine.status_code == 200, mine.text
    assert [item["order_id"] for item in mine.json()["items"]] == [viewer_order["id"]]
    assert mine.json()["total"] == 1
    assert mine.json()["summary"]["count"] == 1

    # 管理员也只看本人销售的单：他人个人账本不出现在管理员列表里
    _login(client)
    admin_list = client.get(LEDGERS, headers=ORIGIN)
    assert admin_list.status_code == 200, admin_list.text
    assert [item["order_id"] for item in admin_list.json()["items"]] == [admin_order["id"]]
    assert viewer_order["id"] not in [item["order_id"] for item in admin_list.json()["items"]]


def test_merchant_ledger_list_skips_orders_without_ledger(client, env):
    _create_order(client, env)
    _create_order(client, env, customer_name="测试客户乙")

    response = client.get(LEDGERS, headers=ORIGIN)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["items"] == []
    assert body["total"] == 0
    assert body["summary"] == {
        "payable": "0",
        "paid": "0",
        "unpaid": "0",
        "count": 0,
        "paid_count": 0,
        "partial_count": 0,
        "unpaid_count": 0,
    }


def test_merchant_ledger_list_requires_permission(client, env):
    assert client.get(LEDGERS, headers=ORIGIN).status_code == 200

    _login(client, "ops1", "Ops@12345")
    denied = client.get(LEDGERS, headers=ORIGIN)
    assert denied.status_code == 403
    assert denied.json()["code"] == 40301

    client.cookies.clear()
    assert client.get(LEDGERS, headers=ORIGIN).status_code == 401


# ---------------------------------------------------------------- 个人结算


def test_personal_settlement_is_idempotent_and_owner_only(client, env):
    order = _disbursed_order(client, env)
    url = f"{ORDERS}/{order['id']}/personal-settlement"

    first = client.post(url, headers=ORIGIN)
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["personal_settled_at"] is not None
    assert body["personal_settled_by"] == 1
    assert body["personal_settled_by_name"] == "陈知行"

    second = client.post(url, headers=ORIGIN)
    assert second.status_code == 200, second.text
    assert second.json()["personal_settled_at"] == body["personal_settled_at"]

    pending = _create_order(client, env)
    not_ready = client.post(f"{ORDERS}/{pending['id']}/personal-settlement", headers=ORIGIN)
    assert not_ready.status_code == 409

    _login(client, "viewer", "Viewer@12345")
    denied = client.post(url, headers=ORIGIN)
    assert denied.status_code == 403


def test_personal_settlement_response_is_masked_for_sales(client, env):
    """032 §4.5：结算接口同样按销售视图下发脱敏值，不能成为 PII 明文旁路。"""
    order = _disbursed_order(client, env)
    env["db"].execute(
        update(MortgageOrder).where(MortgageOrder.id == order["id"]).values(sales_id=2)
    )
    env["db"].commit()

    _login(client, "viewer", "Viewer@12345")
    settled = client.post(f"{ORDERS}/{order['id']}/personal-settlement", headers=ORIGIN)
    assert settled.status_code == 200, settled.text
    body = settled.json()
    assert body["customer_name"] == "测**"
    assert body["customer_phone"] == "138****1111"
    assert body["customer_id_card"] == "310101********1234"
    assert body["bank_full_name"] is None

    # 幂等重复请求走同一脱敏口径。
    again = client.post(f"{ORDERS}/{order['id']}/personal-settlement", headers=ORIGIN)
    assert again.status_code == 200, again.text
    assert again.json()["customer_name"] == "测**"


# ---------------------------------------------------------------- 银行政策裁剪视图


def test_bank_policy_view_employee_fields_only(client, env):
    db = env["db"]
    db.add_all(
        [
            BankPolicyRateTier(
                policy_version_id=env["policy_id"],
                min_amount=Decimal("0"),
                pub_rate=Decimal("6.600"),
                pri_rate=Decimal("6.300"),
            ),
            BankPolicyRateTier(
                policy_version_id=env["policy_id"],
                min_amount=Decimal("1000000"),
                pub_rate=Decimal("7.200"),
                pri_rate=Decimal("6.900"),
            ),
        ]
    )
    db.commit()

    response = client.get(f"{BANKS}/policy-view", headers=ORIGIN)
    assert response.status_code == 200, response.text
    items = response.json()
    item = next(row for row in items if row["bank_short_name"] == env["bank_short_name"])
    assert set(item) == {
        "bank_short_name",
        "branch_label",
        "version_no",
        "effective_from",
        "pub_rate",
        "pri_rate",
        "stage",
        "special",
        "rate_tier_count",
    }
    assert item["branch_label"] == "浦东新区"
    assert item["version_no"] == 3
    assert item["rate_tier_count"] == 2
    assert Decimal(item["pub_rate"]) == Decimal("7.2")
    assert item["stage"] == {"mode": "amount", "value": "300", "note": "测试阶段政策"}
    assert item["special"] == {"mode": "ratio", "value": "0.5", "note": "测试特别政策"}
    assert not any(key.startswith("company") for key in item)


# ---------------------------------------------------------------- phase 与 stats


def test_phase_filters_and_stats_fields(client, env):
    dispatch = _create_order(client, env)
    assert dispatch["stage"] == "dispatch"

    signed = _create_order(client, env)
    _dispatch(client, env, signed["id"])

    pending_approval = _create_order(client, env)
    _dispatch(client, env, pending_approval["id"])
    _sign(client, env, pending_approval["id"])

    rejected = _create_order(client, env)
    _dispatch(client, env, rejected["id"])
    _sign(client, env, rejected["id"])
    _approve(client, env, rejected["id"], approval_result="rejected", approval_amount="0")

    approved_pending = _create_order(client, env)
    _dispatch(client, env, approved_pending["id"])
    _sign(client, env, approved_pending["id"])
    _approve(client, env, approved_pending["id"])

    confirmed = _create_order(client, env)
    _dispatch(client, env, confirmed["id"])
    _sign(client, env, confirmed["id"])
    _approve(client, env, confirmed["id"])
    _business_confirm(client, confirmed["id"])

    _disbursed_order(client, env)

    done_source = _disbursed_order(client, env)
    done = client.post(f"{ORDERS}/{done_source['id']}/complete", headers=ORIGIN)
    assert done.status_code == 200, done.text

    cancelled = _create_order(client, env)
    cancelled_resp = client.post(
        f"{ORDERS}/{cancelled['id']}/cancel", json={"reason": "统计用取消"}, headers=ORIGIN
    )
    assert cancelled_resp.status_code == 200, cancelled_resp.text

    stats = client.get(f"{ORDERS}/stats", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["sales_total"] == 9
    assert body["sales_month_count"] == 9
    assert Decimal(body["sales_month_commercial"]) == Decimal("18000000")
    assert body["missing_materials"] == 1
    counts = body["phase_counts"]
    assert counts["dispatch"] == 1
    assert counts["sign"] == 1
    assert counts["approval_unapproved"] == 2
    assert counts["approval_approved"] == 2
    # 041：业务确认不阻塞放款，approved+pending 与 approved+confirmed 都算待放款。
    assert counts["pending_disbursement"] == 2
    assert counts["disbursed"] == 1
    assert counts["done"] == 1
    assert counts["cancelled"] == 1

    cases = {
        "dispatch": 1,
        "sign": 1,
        "approval_unapproved": 2,
        "approval_approved": 2,
        "pending_disbursement": 2,
        "disbursed": 1,
        "done": 1,
        "cancelled": 1,
    }
    for phase, expected in cases.items():
        listing = client.get(f"{ORDERS}?phase={phase}&page_size=100", headers=ORIGIN)
        assert listing.status_code == 200, (phase, listing.text)
        assert listing.json()["total"] == expected, phase

    filtered_stats = client.get(f"{ORDERS}/stats?phase=dispatch", headers=ORIGIN)
    assert filtered_stats.status_code == 200, filtered_stats.text
    assert filtered_stats.json()["total"] == 1
    assert filtered_stats.json()["phase_counts"]["dispatch"] == 1
    assert filtered_stats.json()["sales_total"] == 9

    invalid = client.get(f"{ORDERS}?phase=unknown", headers=ORIGIN)
    assert invalid.status_code == 422
    assert "phase" in invalid.json()["fieldErrors"]


def test_missing_materials_requires_all_three_groups(client, env):
    order = _disbursed_order(client, env)
    db = env["db"]
    db.add(
        OrderTransferMaintenance(
            order_id=order["id"],
            transfer_date=TODAY,
            cert_date=TODAY,
            release_date=TODAY,
        )
    )
    db.commit()
    # 三组都有日期但无附件，仍算未维护（0/3）。
    stats = client.get(f"{ORDERS}/stats", headers=ORIGIN)
    assert stats.json()["missing_materials"] == 1


def _complete_transfer_maintenance(db: Session, order_id: int) -> None:
    """让三组过户维护都满足「日期 + 放款阶段材料」，测试只验证统计口径，不写真实文件。"""
    db.add(
        OrderTransferMaintenance(
            order_id=order_id,
            transfer_date=TODAY,
            cert_date=TODAY,
            release_date=TODAY,
        )
    )
    for category in ("receipt", "new_property", "release_property_survey"):
        db.add(
            OrderAttachment(
                order_id=order_id,
                attachment_stage="disbursed",
                category=category,
                original_name=f"测试{category}.pdf",
                stored_path=f"test/{order_id}/{category}.pdf",
                content_type="application/pdf",
                size_bytes=1,
            )
        )
    db.commit()


def test_missing_materials_only_counts_attachments_of_same_order(client, env):
    """他单的放款材料不能把本单“补全”：缺资料判定必须按订单关联附件。"""
    missing = _disbursed_order(client, env)
    completed = _disbursed_order(client, env)
    env["db"].add(
        OrderTransferMaintenance(
            order_id=missing["id"],
            transfer_date=TODAY,
            cert_date=TODAY,
            release_date=TODAY,
        )
    )
    env["db"].commit()
    _complete_transfer_maintenance(env["db"], completed["id"])

    stats = client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["missing_materials"] == 1
    assert body["todo_count"] == 1

    materials = client.get(
        f"{ORDERS}?scope=sales&materials_missing=1&page_size=100", headers=ORIGIN
    )
    assert materials.status_code == 200, materials.text
    assert [item["id"] for item in materials.json()["items"]] == [missing["id"]]
    todo = client.get(f"{ORDERS}?scope=sales&todo=1&page_size=100", headers=ORIGIN)
    assert todo.status_code == 200, todo.text
    assert [item["id"] for item in todo.json()["items"]] == [missing["id"]]

    scoped = client.get(f"{ORDERS}/stats?scope=sales&phase=disbursed", headers=ORIGIN)
    assert scoped.status_code == 200, scoped.text
    scoped_body = scoped.json()
    assert scoped_body["total"] == 2
    assert scoped_body["todo_count"] == 1
    assert scoped_body["missing_materials"] == 1
    assert scoped_body["pending_confirm"] == 0

    invalid = client.get(f"{ORDERS}?scope=sales&todo=bogus", headers=ORIGIN)
    assert invalid.status_code == 422, invalid.text
    assert invalid.json()["code"] != 0
    assert invalid.json()["message"]
    assert "todo" in invalid.json()["fieldErrors"]


def test_sales_todo_includes_missing_materials_and_matches_list(client, env):
    """首页只缺资料时的 1 单待办，用 todo 必须能查到，办完维护后才归零。"""
    missing = _disbursed_order(client, env)

    stats = client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["pending_confirm"] == 0
    assert body["missing_materials"] == 1
    assert body["todo_count"] == 1

    todo = client.get(f"{ORDERS}?scope=sales&todo=true&page_size=100", headers=ORIGIN)
    assert todo.status_code == 200, todo.text
    assert todo.json()["total"] == 1
    assert [item["id"] for item in todo.json()["items"]] == [missing["id"]]
    # 旧 Hero 落点只查待确认，确实看不到这单，不能拿来承载合并后的待办数。
    confirm_only = client.get(
        f"{ORDERS}?scope=sales&needs_confirm=true&page_size=100", headers=ORIGIN
    )
    assert confirm_only.json()["total"] == 0

    _complete_transfer_maintenance(env["db"], missing["id"])
    stats = client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN).json()
    assert stats["missing_materials"] == 0
    assert stats["todo_count"] == 0
    assert client.get(f"{ORDERS}?scope=sales&todo=true", headers=ORIGIN).json()["total"] == 0


def test_sales_todo_counts_overlap_once_and_includes_rejected_confirm(client, env):
    """两桶重叠按一单计；待确认包含已驳回，列表与统计始终一致。"""
    pending = _create_order(client, env)
    _dispatch(client, env, pending["id"])
    _sign(client, env, pending["id"])
    _approve(client, env, pending["id"])

    rejected = _create_order(client, env)
    _dispatch(client, env, rejected["id"])
    _sign(client, env, rejected["id"])
    _approve(client, env, rejected["id"])
    response = client.post(
        f"{ORDERS}/{rejected['id']}/business-confirm",
        json={"result": "rejected", "reason": "测试驳回"},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text

    overlap = _create_order(client, env)
    _dispatch(client, env, overlap["id"])
    _sign(client, env, overlap["id"])
    _approve(client, env, overlap["id"])
    _disburse(client, env, overlap["id"])

    stats = client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["pending_confirm"] == 3
    assert body["pending_confirm_only"] == 2
    assert body["rejected_confirm"] == 1
    assert body["missing_materials"] == 1
    assert body["todo_count"] == 3

    todo = client.get(f"{ORDERS}?scope=sales&todo=true&page_size=100", headers=ORIGIN)
    assert todo.status_code == 200, todo.text
    assert todo.json()["total"] == body["todo_count"] == 3
    assert {item["id"] for item in todo.json()["items"]} == {
        pending["id"],
        rejected["id"],
        overlap["id"],
    }


def test_sales_todo_filters_are_server_side_and_respect_other_filters(client, env):
    """缺资料筛选与分页在服务端相遇；todo 与阶段条件保持 AND。"""
    missing = _disbursed_order(client, env)
    pending = _create_order(client, env)
    _dispatch(client, env, pending["id"])
    _sign(client, env, pending["id"])
    _approve(client, env, pending["id"])
    # 让非缺资料单排在前面：旧客户端只取第一页就会把缺资料单漏掉。
    env["db"].execute(
        update(MortgageOrder)
        .where(MortgageOrder.id == missing["id"])
        .values(updated_at=datetime(2026, 1, 1, tzinfo=UTC))
    )
    env["db"].execute(
        update(MortgageOrder)
        .where(MortgageOrder.id == pending["id"])
        .values(updated_at=datetime(2026, 1, 2, tzinfo=UTC))
    )
    env["db"].commit()

    unfiltered = client.get(f"{ORDERS}?scope=sales&page_size=1", headers=ORIGIN).json()
    assert [item["id"] for item in unfiltered["items"]] == [pending["id"]]
    materials = client.get(
        f"{ORDERS}?scope=sales&materials_missing=true&page_size=1", headers=ORIGIN
    )
    assert materials.status_code == 200, materials.text
    assert materials.json()["total"] == 1
    assert [item["id"] for item in materials.json()["items"]] == [missing["id"]]
    stats = client.get(f"{ORDERS}/stats?scope=sales&materials_missing=true", headers=ORIGIN).json()
    assert stats["missing_materials"] == 1

    approval_todo = client.get(
        f"{ORDERS}?scope=sales&todo=true&phase=approval_approved&page_size=100", headers=ORIGIN
    )
    assert approval_todo.status_code == 200, approval_todo.text
    assert approval_todo.json()["total"] == 1
    assert [item["id"] for item in approval_todo.json()["items"]] == [pending["id"]]


def test_sales_todo_keeps_secondary_sales_out_of_confirm_only(client, env):
    """第二销售人不算待确认，但仍是可见协作单缺资料待办的一部分。"""
    confirm_only = _create_order(client, env)
    _dispatch(client, env, confirm_only["id"])
    _sign(client, env, confirm_only["id"])
    _approve(client, env, confirm_only["id"])
    missing = _disbursed_order(client, env)
    env["db"].execute(
        update(MortgageOrder)
        .where(MortgageOrder.id.in_([confirm_only["id"], missing["id"]]))
        .values(
            secondary_sales_id=5,
            secondary_sales_name="销售乙",
            secondary_sales_contribution_percent=Decimal("20.00"),
        )
    )
    env["db"].commit()

    _login(client, "sales2", "Ops@12345")
    stats = client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["pending_confirm"] == 0
    assert body["missing_materials"] == 1
    assert body["todo_count"] == 1
    todo = client.get(f"{ORDERS}?scope=sales&todo=true&page_size=100", headers=ORIGIN)
    assert todo.status_code == 200, todo.text
    assert todo.json()["total"] == 1
    assert [item["id"] for item in todo.json()["items"]] == [missing["id"]]


# ---------------------------------------------------------------- 跟单数据范围与候选


def test_follow_up_scope_and_detail_forbidden(client, env):
    unassigned = _create_order(client, env)
    assigned_self = _create_order(client, env)
    _dispatch(client, env, assigned_self["id"], follow_up_id=3)
    assigned_other = _create_order(client, env)
    _dispatch(client, env, assigned_other["id"], follow_up_id=4)

    _login(client, "ops1", "Ops@12345")
    listing = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    ids = {item["id"] for item in listing.json()["items"]}
    assert ids == {unassigned["id"], assigned_self["id"]}
    assert client.get(f"{ORDERS}?scope=all", headers=ORIGIN).status_code == 403
    assert client.get(f"{ORDERS}/{unassigned['id']}", headers=ORIGIN).status_code == 200
    assert client.get(f"{ORDERS}/{assigned_self['id']}", headers=ORIGIN).status_code == 200
    denied = client.get(f"{ORDERS}/{assigned_other['id']}", headers=ORIGIN)
    assert denied.status_code == 403
    assert denied.json()["message"] == "无访问权限"

    stats = client.get(f"{ORDERS}/stats", headers=ORIGIN)
    assert stats.json()["total"] == 2

    _login(client)
    assert client.get(f"{ORDERS}?page_size=100", headers=ORIGIN).json()["total"] == 3
    assert client.get(f"{ORDERS}/{assigned_other['id']}", headers=ORIGIN).status_code == 200


def test_follow_up_options_lists_eligible_staff(client, env):
    response = client.get(f"{ORDERS}/follow-up-options", headers=ORIGIN)
    assert response.status_code == 200, response.text
    payload = response.json()
    ids = {item["id"] for item in payload}
    assert {1, 3, 4}.issubset(ids)
    assert 2 not in ids  # 纯销售无跟单办理权限
    assert all(set(item) == {"id", "name"} for item in payload)

    _login(client, "viewer", "Viewer@12345")
    assert client.get(f"{ORDERS}/follow-up-options", headers=ORIGIN).status_code == 403


def test_personal_settled_fields_visible_in_list(client, env):
    order = _disbursed_order(client, env)
    client.post(f"{ORDERS}/{order['id']}/personal-settlement", headers=ORIGIN)
    listing = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    item = next(row for row in listing.json()["items"] if row["id"] == order["id"])
    assert item["personal_settled_at"] is not None
    assert item["personal_settled_by_name"] == "陈知行"


# ---------------------------------------------------------------- 销售详情保存


def test_sales_fields_partial_update_and_validation(client, env):
    order = _create_order(client, env)
    url = f"{ORDERS}/{order['id']}/sales-fields"

    saved = client.patch(
        url,
        json={
            "contract_amount": "2800000.00",
            "loan_count": "二套",
            "multi_child": True,
            "supervision": "纯监管",
            "supervision_agency": "置业担保",
            "customer_name": "测试客户乙",
            "customer_phone": "13800002222",
            "marriage": "已婚",
            "work_type": "企业主",
            "special_note": "销售补充说明",
        },
        headers=ORIGIN,
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert Decimal(body["contract_amount"]) == Decimal("2800000.00")
    assert body["loan_count"] == "二套"
    assert body["multi_child"] is True
    assert body["supervision"] == "纯监管"
    assert body["supervision_agency"] == "置业担保"
    # 032 §4.5：销售视图只回脱敏姓名；库里仍保存明文，掩码值回传不覆盖。
    assert body["customer_name"] == "测**"
    assert body["marriage"] == "已婚"
    assert body["special_note"] == "销售补充说明"
    stored = env["db"].get(MortgageOrder, order["id"])
    assert stored is not None and stored.customer_name == "测试客户乙"

    # 局部更新：只改 multi_child，不清空其他已保存字段。
    partial = client.patch(url, json={"multi_child": False}, headers=ORIGIN)
    assert partial.status_code == 200, partial.text
    assert partial.json()["multi_child"] is False
    assert partial.json()["customer_name"] == "测**"
    assert partial.json()["supervision"] == "纯监管"

    missing_agency = client.patch(
        url,
        json={"supervision": "带押过户", "supervision_agency": None},
        headers=ORIGIN,
    )
    assert missing_agency.status_code == 422
    assert "supervision_agency" in missing_agency.json()["fieldErrors"]

    over_contract = client.patch(url, json={"contract_amount": "1000000.00"}, headers=ORIGIN)
    assert over_contract.status_code == 422
    assert "loan_amount" in over_contract.json()["fieldErrors"]

    _login(client, "viewer", "Viewer@12345")
    denied = client.patch(url, json={"multi_child": True}, headers=ORIGIN)
    assert denied.status_code == 403


def test_sales_fields_rejected_in_final_stage(client, env):
    order = _create_order(client, env)
    env["db"].execute(
        update(MortgageOrder).where(MortgageOrder.id == order["id"]).values(stage="done")
    )
    env["db"].commit()
    response = client.patch(
        f"{ORDERS}/{order['id']}/sales-fields", json={"multi_child": True}, headers=ORIGIN
    )
    assert response.status_code == 409


# ---------------------------------------------------------------- D13/D21 人员电话


def test_sales_own_order_exposes_staff_phones(client, env):
    _login(client, "viewer", "Viewer@12345")
    order = _create_order(
        client,
        env,
        store_id=env["sales_store_id"],
        agent_id=env["sales_agent_id"],
    )
    _login(client)
    _dispatch(client, env, order["id"], follow_up_id=3)

    _login(client, "viewer", "Viewer@12345")
    listing = client.get(f"{ORDERS}?scope=sales", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    item = listing.json()["items"][0]
    # D21：销售本人订单可见完整信贷员电话（前端展示脱敏）；D13：本人订单可见跟单人电话。
    assert item["officer_phone"] == "13800009999"
    assert item["follow_up_phone"] == "13900000003"

    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    assert detail.json()["officer_phone"] == "13800009999"
    assert detail.json()["follow_up_phone"] == "13900000003"

    _login(client, "ops1", "Ops@12345")
    ops_detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert ops_detail.status_code == 200, ops_detail.text
    assert ops_detail.json()["follow_up_phone"] == "13900000003"

    _login(client, "sales2", "Ops@12345")
    assert client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN).status_code == 403


# ---------------------------------------------------------------- D20 过户文件写权限


def test_transfer_write_for_sales_owner(client, env):
    _login(client, "viewer", "Viewer@12345")
    order = _create_order(
        client, env, store_id=env["sales_store_id"], agent_id=env["sales_agent_id"]
    )
    _login(client)
    _dispatch(client, env, order["id"])
    _sign(client, env, order["id"])
    _approve(client, env, order["id"])
    _disburse(client, env, order["id"])

    _login(client, "viewer", "Viewer@12345")
    maintenance_url = f"{ORDERS}/{order['id']}/transfer-maintenance/transfer"
    saved = client.put(maintenance_url, json={"date": TODAY.isoformat()}, headers=ORIGIN)
    assert saved.status_code == 200, saved.text
    assert saved.json()["maintained_count"] == 0  # 只有日期、无附件仍为待补齐

    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 4
    uploaded = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("测试回执.png", png, "image/png")},
        data={"stage": "disbursed", "category": "receipt"},
        headers=ORIGIN,
    )
    assert uploaded.status_code == 201, uploaded.text
    attachment = uploaded.json()
    assert attachment["stage"] == "disbursed"

    deleted = client.delete(
        f"{ORDERS}/{order['id']}/attachments/{attachment['id']}", headers=ORIGIN
    )
    assert deleted.status_code == 204, deleted.text

    # 他人（另一销售）同接口一律 403。
    _login(client, "sales2", "Ops@12345")
    assert (
        client.put(maintenance_url, json={"date": TODAY.isoformat()}, headers=ORIGIN).status_code
        == 403
    )
    denied_upload = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("测试回执2.png", png, "image/png")},
        data={"stage": "disbursed", "category": "receipt"},
        headers=ORIGIN,
    )
    assert denied_upload.status_code == 403

    # 跟单（order.case.update）仍可删除销售单的放款附件。
    _login(client)
    ops_attachment = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("测试撤押.png", png, "image/png")},
        data={"stage": "disbursed", "category": "release_property_survey"},
        headers=ORIGIN,
    )
    assert ops_attachment.status_code == 201, ops_attachment.text
    _login(client, "sales2", "Ops@12345")
    denied_delete = client.delete(
        f"{ORDERS}/{order['id']}/attachments/{ops_attachment.json()['id']}", headers=ORIGIN
    )
    assert denied_delete.status_code == 403
    _login(client)
    removed = client.delete(
        f"{ORDERS}/{order['id']}/attachments/{ops_attachment.json()['id']}", headers=ORIGIN
    )
    assert removed.status_code == 204, removed.text


def test_transfer_write_rejected_before_approved(client, env):
    _login(client, "viewer", "Viewer@12345")
    order = _create_order(
        client, env, store_id=env["sales_store_id"], agent_id=env["sales_agent_id"]
    )
    _login(client)
    _dispatch(client, env, order["id"])
    _sign(client, env, order["id"])  # approval_result=pending
    _login(client, "viewer", "Viewer@12345")
    url = f"{ORDERS}/{order['id']}/transfer-maintenance/transfer"
    assert client.put(url, json={"date": TODAY.isoformat()}, headers=ORIGIN).status_code == 403


def test_idempotency_key_replays_write(client, env):
    """同一 Idempotency-Key 的重试回放首次结果，不重复流转订单（032 §4.9）。"""
    order = _create_order(client, env)
    token = client.post(
        LOGIN,
        json={"account": "admin", "password": "Admin@12345", "remember": False},
        headers={**ORIGIN, "X-Client": "miniapp"},
    ).json()["access_token"]
    auth = {"Authorization": f"Bearer {token}"}
    headers = {**ORIGIN, **auth, "Idempotency-Key": "mini-idem-dispatch-1"}
    first = client.patch(
        f"{ORDERS}/{order['id']}/dispatch", json=_dispatch_payload(env), headers=headers
    )
    assert first.status_code == 200, first.text
    assert first.json()["stage"] == "sign"

    replay = client.patch(
        f"{ORDERS}/{order['id']}/dispatch", json=_dispatch_payload(env), headers=headers
    )
    assert replay.status_code == 200, replay.text
    assert replay.json() == first.json()

    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN).json()
    dispatched_events = [event for event in detail["events"] if event["event_type"] == "dispatched"]
    assert len(dispatched_events) == 1

    # 新键重试仍按真实状态校验（已派单），说明幂等键不会吞掉业务状态。
    again = client.patch(
        f"{ORDERS}/{order['id']}/dispatch",
        json=_dispatch_payload(env),
        headers={**ORIGIN, **auth, "Idempotency-Key": "mini-idem-dispatch-2"},
    )
    assert again.status_code == 409
