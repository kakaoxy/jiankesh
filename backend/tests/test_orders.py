"""按揭订单域接口测试：状态机、编号、财务联动、权限裁剪、附件与改派。

测试数据全部为虚构客户与机构，禁止真实 PII。
"""

from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import (
    AuditLog,
    Bank,
    BankBranch,
    BankPolicyVersion,
    FinanceOrder,
    LoanOfficer,
    MerchantAgent,
    MerchantStore,
    MortgageOrder,
    OrderNumberSequence,
    OrderReassignmentRequest,
    RolePermission,
    User,
)
from app.schemas.bank import PolicyRateTier, PolicyResolveResponse, PolicySummary
from app.services.orders.common import policy_snapshot_of

ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"
ORDERS = "/api/v1/orders"
BANK_OPTIONS = "/api/v1/banks/options"
SALES_OPTIONS = f"{ORDERS}/sales-options"

TODAY = date.today()
_DEFAULT_STORE: dict[str, int | None] = {"store_id": None, "agent_id": None}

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
def order_env(client, db: Session):
    """授订单权限并造一套假银行/支行/信贷员/政策；返回关键 id。"""
    db.execute(update(User).where(User.id.in_([1, 2])).values(must_change_password=False))
    db.commit()
    _grant(db, 1, ORDER_PERMISSIONS)
    _grant(db, 2, SALES_PERMISSIONS)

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
        branch_id=branch.id,
        name="测试信贷员",
        phone="13800009999",
        status="active",
    )
    store = MerchantStore(owner_id=1, name=f"测试报单门店{suffix}", status="active")
    db.add(store)
    db.flush()
    agent = MerchantAgent(
        store_id=store.id,
        name=f"测试报单经纪人{suffix}",
        phone="13800007777",
        status="active",
    )
    policy = BankPolicyVersion(
        branch_id=branch.id,
        version_no=1,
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
    db.add_all([officer, agent, policy])
    db.commit()
    _DEFAULT_STORE.update(store_id=store.id, agent_id=agent.id)
    client.headers["origin"] = settings.app_origin
    _login(client)
    yield {
        "db": db,
        "branch_id": branch.id,
        "officer_id": officer.id,
        "store_id": store.id,
        "agent_id": agent.id,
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
        "loan_count": "首套",
        "multi_child": False,
        "special_note": "演示假数据",
    }
    if _DEFAULT_STORE["store_id"] is not None:
        data["store_id"] = _DEFAULT_STORE["store_id"]
        data["agent_id"] = _DEFAULT_STORE["agent_id"]
    data.update(overrides)
    # 030：报单商贷/组合贷的商贷金额必填。未显式覆盖时按 loan_amount 补默认拆分，
    # 保留既有用例使用 _order_payload(loan_method=...) 的写法；显式传 None 仍可测拦截。
    if "commercial_loan_amount" not in overrides and data.get("loan_method") == "商贷":
        data["commercial_loan_amount"] = data.get("loan_amount")
    return data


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


def _sign_payload(**overrides) -> dict:
    data = {
        "sign_date": TODAY.isoformat(),
        "sign_address": "测试路 1 号测试大厦",
        "property_address": "上海市浦东新区测试路 1 号 101 室",
        "loan_method": "商贷",
        "loan_amount": "2000000.00",
        "loan_count": "首套",
        "customer_name": "测试客户甲",
        "sales_policy_side": "pri",
        "sales_stage_applied": False,
        "sales_special_applied": False,
        "supervision": "不监管",
        "has_cost": True,
        "cost_amount": "5000.00",
        "cost_note": "测试成本",
    }
    data.update(overrides)
    return data


def _approval_payload(**overrides) -> dict:
    data = {
        "approval_date": TODAY.isoformat(),
        "approval_result": "approved",
        "approval_bank_name": "测试按揭银行",
        "approval_amount": "2000000.00",
        "disbursement_condition": "收件收据放款",
        "approval_note": "测试审批通过",
    }
    data.update(overrides)
    return data


def _create_order(client, **overrides) -> dict:
    response = client.post(ORDERS, json=_order_payload(**overrides), headers=ORIGIN)
    assert response.status_code == 201, response.text
    return response.json()


def _dispatch(client, order_id: int, env: dict, **overrides) -> dict:
    response = client.patch(
        f"{ORDERS}/{order_id}/dispatch",
        json=_dispatch_payload(env, **overrides),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _signed_order(client, env: dict) -> dict:
    order = _create_order(client)
    _dispatch(client, order["id"], env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert response.status_code == 200, response.text
    return response.json()


def _signed_order_without_agent(client, env: dict) -> dict:
    """028：签单可选对接经纪人；用于业务确认补充经纪人的用例。"""
    order = _create_order(client, agent_id=None)
    _dispatch(client, order["id"], env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert response.status_code == 200, response.text
    assert response.json()["agent_id"] is None
    return response.json()


def _store_with_agent(
    db: Session, owner_id: int, store_name: str, agent_name: str
) -> tuple[MerchantStore, MerchantAgent]:
    """建一家指定销售人维护的启用门店与启用经纪人，名称加后缀避免用例间冲突。"""
    suffix = uuid4().hex[:6]
    store = MerchantStore(owner_id=owner_id, name=f"{store_name}{suffix}", status="active")
    db.add(store)
    db.flush()
    agent = MerchantAgent(
        store_id=store.id, name=f"{agent_name}{suffix}", phone="13800005555", status="active"
    )
    db.add(agent)
    db.commit()
    return store, agent


def test_agent_contact_is_reference(client, order_env):
    """对接人姓名/电话不落订单快照：新建单只存 agent_id，读时取经纪人当前档案。"""
    db: Session = order_env["db"]
    suffix = uuid4().hex[:6]
    store = MerchantStore(owner_id=1, name=f"测试门店{suffix}", status="active")
    db.add(store)
    db.flush()
    agent = MerchantAgent(
        store_id=store.id, name="测试经纪人甲", phone="13800007777", status="active"
    )
    db.add(agent)
    db.commit()

    order = _create_order(
        client,
        store_id=store.id,
        store_name=None,
        agent_id=agent.id,
        agent_name=None,
    )
    assert order["agent_name"] == "测试经纪人甲"
    assert order["contact_name"] == "测试经纪人甲"
    assert order["contact_phone"] == "13800007777"
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.contact_name is None
    assert stored.contact_phone is None

    agent.name = "测试经纪人乙"
    agent.phone = "13900008888"
    db.commit()
    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    assert detail.json()["contact_name"] == "测试经纪人乙"
    assert detail.json()["contact_phone"] == "13900008888"
    found = client.get(f"{ORDERS}?keyword=测试经纪人乙", headers=ORIGIN)
    assert found.status_code == 200, found.text
    assert any(item["id"] == order["id"] for item in found.json()["items"])


def test_create_order_rejects_store_not_owned_by_sales(client, order_env):
    """报单门店必须由订单销售人本人维护；管理员不能替他人选自己的门店。"""
    response = client.post(ORDERS, json=_order_payload(sales_id=2), headers=ORIGIN)
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42243
    assert body["fieldErrors"]["store_id"] == "门店须为所选销售人本人维护"


def test_create_order_accepts_store_owned_by_sales(client, order_env):
    """销售人本人维护的门店可正常报单，门店/经纪人快照来自所选档案。"""
    store, agent = _store_with_agent(order_env["db"], 2, "销售二门店", "销售二经纪人")
    order = _create_order(client, sales_id=2, store_id=store.id, agent_id=agent.id)
    assert order["store_id"] == store.id
    assert order["store_name"] == store.name
    assert order["agent_id"] == agent.id
    assert order["agent_name"] == agent.name
    assert order["sales_id"] == 2


def test_create_order_splits_combo_loan_amount(client, order_env):
    order = _create_order(
        client,
        loan_method="组合贷",
        loan_amount="2500000.00",
        commercial_loan_amount="1800000.00",
        fund_loan_amount="700000.00",
    )
    assert order["loan_amount"] == "2500000.00"
    assert order["commercial_loan_amount"] == "1800000.00"
    assert order["fund_loan_amount"] == "700000.00"


def test_create_order_pure_loan_splits(client, order_env):
    """030：纯商贷必须显式传商贷拆分；纯公积金缺拆分时后端按贷款方式补全。"""
    commercial = _create_order(
        client,
        loan_method="商贷",
        loan_amount="2000000.00",
        commercial_loan_amount="2000000.00",
    )
    assert commercial["loan_amount"] == "2000000.00"
    assert commercial["commercial_loan_amount"] == "2000000.00"
    assert Decimal(commercial["fund_loan_amount"]) == Decimal("0")

    fund = _create_order(client, loan_method="公积金", loan_amount="2000000.00")
    assert fund["loan_amount"] == "2000000.00"
    assert Decimal(fund["commercial_loan_amount"]) == Decimal("0")
    assert fund["fund_loan_amount"] == "2000000.00"


def test_create_order_pure_fund_keeps_amount_optional(client, order_env):
    """030：纯公积金金额仍选填；前端清空金额提交 0.00、直连 API 提交 null 都必须落单。

    回归：resolve_loan_split 曾把显式 0.00 当成「金额为 0」，整单被 42234 误拒。
    """
    zero = _create_order(
        client,
        loan_method="公积金",
        loan_amount=None,
        commercial_loan_amount=None,
        fund_loan_amount="0.00",
    )
    assert zero["loan_method"] == "公积金"
    assert zero["loan_amount"] is None
    assert zero["commercial_loan_amount"] is None
    assert zero["fund_loan_amount"] is None

    empty = _create_order(
        client,
        loan_method="公积金",
        loan_amount=None,
        commercial_loan_amount=None,
        fund_loan_amount=None,
    )
    assert empty["loan_amount"] is None
    assert empty["fund_loan_amount"] is None


def test_create_order_requires_commercial_amount_for_pure_commercial(client, order_env):
    """030：纯商贷报单不再允许只传总额、由后端补商贷拆分。"""
    response = client.post(
        ORDERS,
        json=_order_payload(
            loan_method="商贷",
            loan_amount="2000000.00",
            commercial_loan_amount=None,
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == 42234
    assert "commercial_loan_amount" in response.json()["fieldErrors"]


def test_create_combo_requires_split_amounts(client, order_env):
    """030：组合贷报单必须同时提交商贷/公积金拆分。"""
    missing_both = client.post(
        ORDERS,
        json=_order_payload(
            loan_method="组合贷",
            loan_amount="2500000.00",
            commercial_loan_amount=None,
            fund_loan_amount=None,
        ),
        headers=ORIGIN,
    )
    assert missing_both.status_code == 422, missing_both.text
    assert missing_both.json()["code"] == 42234
    assert "commercial_loan_amount" in missing_both.json()["fieldErrors"]
    assert "fund_loan_amount" in missing_both.json()["fieldErrors"]


def test_create_order_requires_store(client, order_env):
    """报单必须选择签单门店；缺失或传 null 均由 Pydantic 422 拦截（027）。"""
    payload = _order_payload()
    payload.pop("store_id")
    missing = client.post(ORDERS, json=payload, headers=ORIGIN)
    assert missing.status_code == 422, missing.text
    assert "store_id" in missing.json()["fieldErrors"]

    null_store = client.post(ORDERS, json=_order_payload(store_id=None), headers=ORIGIN)
    assert null_store.status_code == 422, null_store.text
    assert "store_id" in null_store.json()["fieldErrors"]


def test_create_order_requires_address(client, order_env):
    """064：报单签单地址必填，缺失或传 null 均由 Pydantic 422 拦截。"""
    payload = _order_payload()
    payload.pop("appointment_address")
    missing = client.post(ORDERS, json=payload, headers=ORIGIN)
    assert missing.status_code == 422, missing.text
    body = missing.json()
    assert body["code"] == 42201
    assert body["fieldErrors"]["appointment_address"] == "该字段为必填项"

    null_address = client.post(
        ORDERS, json=_order_payload(appointment_address=None), headers=ORIGIN
    )
    assert null_address.status_code == 422, null_address.text
    assert "appointment_address" in null_address.json()["fieldErrors"]


def test_create_rejects_short_or_blank_address(client, order_env):
    """064：与派单/签单确认同值，签单地址 ≥2 字；纯空白去空格后按必填拦截。"""
    short = client.post(ORDERS, json=_order_payload(appointment_address="沪"), headers=ORIGIN)
    assert short.status_code == 422, short.text
    assert short.json()["code"] == 42201
    assert short.json()["fieldErrors"]["appointment_address"] == "长度不能少于 2 个字符"

    blank = client.post(ORDERS, json=_order_payload(appointment_address="   "), headers=ORIGIN)
    assert blank.status_code == 422, blank.text
    assert blank.json()["fieldErrors"]["appointment_address"] == "长度不能少于 2 个字符"

    trimmed = _create_order(client, appointment_address="  上海市浦东新区测试路 2 号  ")
    assert trimmed["appointment_address"] == "上海市浦东新区测试路 2 号"


def test_create_combo_requires_both_split_amounts(client, order_env):
    response = client.post(
        ORDERS,
        json=_order_payload(
            loan_method="组合贷",
            commercial_loan_amount="1800000.00",
            fund_loan_amount="0",
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == 42234


def test_full_flow_number_policy_finance_and_confirm(client, order_env):
    created = client.post(ORDERS, json=_order_payload(), headers=ORIGIN)
    assert created.status_code == 201, created.text
    order = created.json()
    assert order["appointment_no"] == f"A-{1000 + order['id']}"
    assert order["stage"] == "dispatch"
    assert order["sales_name"] == "陈知行"

    dispatched = _dispatch(client, order["id"], order_env)
    assert dispatched["stage"] == "sign"
    assert dispatched["bank_full_name"].endswith("测试支行")
    assert dispatched["officer_name"] == "测试信贷员"
    assert dispatched["sales_policy_side"] is None
    assert dispatched["sales_policy_rate"] is None
    assert dispatched["sales_policy_amount"] is None
    assert dispatched["sales_policy"] is None

    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert signed.status_code == 200, signed.text
    body = signed.json()
    expected_no = f"JK{TODAY:%Y%m}001"
    assert body["order_no"] == expected_no
    assert body["finance_order_no"] == f"FD-{expected_no}"
    assert body["stage"] == "approval"
    assert body["business_confirm"] == "pending"
    assert body["policy_snapshot"]["version_no"] == 1
    assert body["policy_snapshot"]["pri_rate"] == "6.500"
    assert body["policy_snapshot"]["company_pub_rate"] == "6.900"
    assert body["policy_snapshot"]["company_pri_rate"] == "6.100"
    assert body["policy_snapshot"]["company_sub_rate"] == "6.300"
    assert "sub_rate" not in body["policy_snapshot"]
    assert body["policy_snapshot"]["stage_mode"] == "amount"
    assert body["policy_snapshot"]["stage_value"] == "300.00"
    assert body["policy_snapshot"]["stage_note"] == "测试阶段政策"
    assert body["policy_snapshot"]["special_mode"] == "ratio"
    assert body["policy_snapshot"]["special_value"] == "0.50"
    assert body["policy_snapshot"]["special_note"] == "测试特别政策"
    assert "matched_tier" not in body["policy_snapshot"]
    assert body["sales_policy_side"] == "pri"
    assert body["sales_policy_rate"] == "6.500"
    assert body["sales_pub_subsidy"] is False
    assert body["sales_pub_subsidy_rate"] is None
    assert body["sales_policy_version_no"] == 1
    assert Decimal(body["sales_policy_amount"]) == Decimal("13000.00")
    assert "对私 6.5‰" in body["sales_policy"]
    assert Decimal(body["cost_amount"]) == Decimal("5000.00")

    db: Session = order_env["db"]
    db.expire_all()
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order["id"]))
    assert finance is not None
    assert finance.status == "pending"
    assert finance.archive_ready is False
    assert finance.commission_locked is True
    assert finance.other_cost == Decimal("5000.00")

    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["approval_result"] == "approved"
    assert approved.json()["business_confirm"] == "pending"

    rejected = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "rejected", "reason": "资料不齐"},
        headers=ORIGIN,
    )
    assert rejected.status_code == 200, rejected.text
    db.expire_all()
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order["id"]))
    assert finance.archive_ready is False
    assert finance.commission_locked is True

    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    db.expire_all()
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order["id"]))
    assert finance.archive_ready is True
    assert finance.commission_locked is False

    disbursed = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": "2000000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    assert disbursed.json()["stage"] == "disbursed"
    db.expire_all()
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order["id"]))
    assert finance.status == "disbursed"
    assert finance.disbursed_at is not None
    assert finance.archive_ready is True

    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert detail.status_code == 200
    titles = [event["title"] for event in detail.json()["events"]]
    for title in ("创建预约单", "派单", "签单确认", "审批通过", "销售驳回", "销售确认", "放款登记"):
        assert title in titles
    assert f"JK{TODAY:%Y%m}001" == detail.json()["order_no"]


def test_sign_rejects_retired_employee_subsidy(client, order_env):
    """旧客户端继续提交员工端对公补贴时明确拒绝，避免前后端金额口径不一致。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(sales_pub_subsidy=True),
        headers=ORIGIN,
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42201


def test_disbursement_not_blocked_by_pending_business_confirm(client, order_env):
    """041：业务确认不阻塞放款；完结仍要求业务确认。"""
    order = _signed_order(client, order_env)
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["business_confirm"] == "pending"

    # 跟单「等放款」阶段键应包含该单（业务确认未完成也算待放款）。
    listing = client.get(f"{ORDERS}?phase=pending_disbursement&page_size=100", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    assert order["id"] in [item["id"] for item in listing.json()["items"]]

    disbursed = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": "2000000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    assert disbursed.json()["stage"] == "disbursed"

    complete = client.post(f"{ORDERS}/{order['id']}/complete", headers=ORIGIN)
    assert complete.status_code == 409, complete.text
    assert complete.json()["code"] == 40930
    assert "业务未确认" in complete.json()["message"]


def test_order_write_response_is_masked_for_sales_role(client, order_env):
    """032 §4.5/C2：纯销售角色即使被额外授予办理权限，写接口也不得下发客户明文 PII。"""
    db: Session = order_env["db"]
    _grant(db, 2, ("order.case.update",))
    store, agent = _store_with_agent(db, 2, "销售写响应门店", "销售写响应经纪人")
    _login(client, "viewer", "Viewer@12345")
    order = _create_order(client, store_id=store.id, agent_id=agent.id)
    _login(client)
    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert signed.status_code == 200, signed.text
    _login(client, "viewer", "Viewer@12345")

    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    body = approved.json()
    assert body["customer_name"] == "测**"
    assert body["customer_phone"] == "138****1111"
    assert body["customer_id_card"] == "310101********1234"
    assert body["bank_full_name"] is None


def test_sales_scope_masks_and_cannot_dispatch(client, order_env):
    viewer_store, viewer_agent = _store_with_agent(
        order_env["db"], 2, "销售视角门店", "销售视角经纪人"
    )
    _login(client, "viewer", "Viewer@12345")
    own = _create_order(client, store_id=viewer_store.id, agent_id=viewer_agent.id)
    assert own["sales_name"] == "李四"
    _login(client)
    _dispatch(client, own["id"], order_env)
    admin_order = _create_order(client)

    _login(client, "viewer", "Viewer@12345")
    forbidden = client.patch(
        f"{ORDERS}/{own['id']}/dispatch",
        json=_dispatch_payload(order_env),
        headers=ORIGIN,
    )
    assert forbidden.status_code == 403
    assert client.get(f"{ORDERS}?scope=all", headers=ORIGIN).status_code == 403
    assert client.get(f"{ORDERS}/{admin_order['id']}", headers=ORIGIN).status_code == 403

    listing = client.get(f"{ORDERS}?scope=sales", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    payload = listing.json()
    assert payload["total"] == 1
    item = payload["items"][0]
    assert item["id"] == own["id"]
    assert item["bank_full_name"] is None
    # 032 §4.5：销售端客户姓名/证件号仅下发脱敏值，前端原样展示。
    assert item["customer_name"] == "测**"
    assert item["customer_id_card"] is None or "*" in item["customer_id_card"]
    # D21：本人订单信贷员姓名+电话可下发（前端负责脱敏展示与直拨）。
    assert item["officer_phone"] == "13800009999"
    # 成本对销售可见（需求 7）；未签单订单成本为 0，机构全称仍不下发。
    assert Decimal(item["cost_amount"]) == Decimal("0")
    assert item["cost_note"] is None

    detail = client.get(f"{ORDERS}/{own['id']}", headers=ORIGIN)
    assert detail.status_code == 200
    assert detail.json()["bank_full_name"] is None
    assert detail.json()["officer_phone"] == "13800009999"
    assert detail.json()["customer_name"] == "测**"
    # 脱敏展示值回传保存时不得覆盖明文客户信息。
    saved = client.patch(
        f"{ORDERS}/{own['id']}/sales-fields",
        json={"customer_name": "测**", "customer_phone": "138****0000", "marriage": "未婚"},
        headers=ORIGIN,
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["customer_name"] == "测**"

    # 030：签单确认后报单人（无 order.case.view）仍需能读本人订单详情。
    _login(client)
    signed = client.post(f"{ORDERS}/{own['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN)
    assert signed.status_code == 200, signed.text
    _login(client, "viewer", "Viewer@12345")
    signed_detail = client.get(f"{ORDERS}/{own['id']}", headers=ORIGIN)
    assert signed_detail.status_code == 200, signed_detail.text
    assert signed_detail.json()["order_no"] is not None
    assert signed_detail.json()["bank_full_name"] is None
    assert signed_detail.json()["officer_phone"] == "13800009999"


def test_attachment_upload_download_delete(client, order_env, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "order_attachment_dir", str(tmp_path / "attachments"))
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    url = f"{ORDERS}/{order['id']}/attachments"
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 4

    uploaded = client.post(
        url,
        files={"file": ("测试凭证.png", png, "image/png")},
        data={"stage": "dispatch", "category": "id_card"},
        headers=ORIGIN,
    )
    assert uploaded.status_code == 201, uploaded.text
    attachment = uploaded.json()
    assert attachment["stage"] == "dispatch"
    assert attachment["category"] == "id_card"
    assert attachment["original_name"] == "测试凭证.png"
    assert attachment["content_type"] == "image/png"
    assert attachment["size_bytes"] == len(png)
    assert attachment["download_url"].endswith(f"/{attachment['id']}")

    # 038：同阶段同分类允许多份（小程序按「分类 → 文件列表」展示，不再一类只留一份）。
    second = client.post(
        url,
        files={"file": ("第二份.png", png, "image/png")},
        data={"stage": "dispatch", "category": "id_card"},
        headers=ORIGIN,
    )
    assert second.status_code == 201, second.text
    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert detail.status_code == 200
    same_category = [
        item
        for item in detail.json()["attachments"]
        if item["stage"] == "dispatch" and item["category"] == "id_card"
    ]
    assert len(same_category) == 2

    download = client.get(attachment["download_url"], headers=ORIGIN)
    assert download.status_code == 200
    assert download.content == png
    assert download.headers["content-type"] == "image/png"

    inline = client.get(attachment["download_url"], params={"inline": "1"}, headers=ORIGIN)
    assert inline.status_code == 200
    assert inline.headers["content-disposition"].startswith("inline;")

    bad_ext = client.post(
        url,
        files={"file": ("说明.txt", b"hello", "text/plain")},
        data={"stage": "dispatch", "category": "other"},
        headers=ORIGIN,
    )
    assert bad_ext.status_code == 422

    spoofed = client.post(
        url,
        files={"file": ("伪造.png", b"not-a-png", "image/png")},
        data={"stage": "dispatch", "category": "other"},
        headers=ORIGIN,
    )
    assert spoofed.status_code == 422

    # 038：单文件上限放宽到 50MB，>10MB 的文件应能通过；默认值断言防回退。
    default_max_bytes = settings.order_attachment_max_bytes
    assert default_max_bytes == 50 * 1024 * 1024
    large_png = b"\x89PNG\r\n\x1a\n" + b"0" * (11 * 1024 * 1024)
    large_uploaded = client.post(
        url,
        files={"file": ("大图11M.png", large_png, "image/png")},
        data={"stage": "dispatch", "category": "other"},
        headers=ORIGIN,
    )
    assert large_uploaded.status_code == 201, large_uploaded.text
    assert large_uploaded.json()["size_bytes"] == len(large_png)

    monkeypatch.setattr(settings, "order_attachment_max_bytes", 8)
    oversized = client.post(
        url,
        files={"file": ("大图.png", png, "image/png")},
        data={"stage": "dispatch", "category": "other"},
        headers=ORIGIN,
    )
    assert oversized.status_code == 422
    assert oversized.json()["code"] == 42236
    assert "file" in oversized.json()["fieldErrors"]
    monkeypatch.setattr(settings, "order_attachment_max_bytes", default_max_bytes)

    removed = client.delete(attachment["download_url"], headers=ORIGIN)
    assert removed.status_code == 204
    assert client.get(attachment["download_url"], headers=ORIGIN).status_code == 404


def test_attachment_download_requires_password_changed(
    client, order_env, tmp_path, monkeypatch, db
):
    monkeypatch.setattr(settings, "order_attachment_dir", str(tmp_path / "attachments"))
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 2
    uploaded = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("凭证.png", png, "image/png")},
        data={"stage": "dispatch", "category": "other"},
        headers=ORIGIN,
    )
    assert uploaded.status_code == 201, uploaded.text

    db.execute(update(User).where(User.id == 1).values(must_change_password=True))
    db.commit()
    try:
        response = client.get(uploaded.json()["download_url"], headers=ORIGIN)
        assert response.status_code == 403
        assert response.json()["code"] == 40303
    finally:
        db.execute(update(User).where(User.id == 1).values(must_change_password=False))
        db.commit()


def test_attachment_stage_archive_and_sales_upload(client, order_env, tmp_path, monkeypatch):
    """阶段归档计数、阶段×分类校验、inline 预览与销售本人订单上传。"""
    monkeypatch.setattr(settings, "order_attachment_dir", str(tmp_path / "attachments"))
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 4

    store, agent = _store_with_agent(order_env["db"], 2, "销售上传门店", "销售上传经纪人")
    order = _create_order(client, sales_id=2, store_id=store.id, agent_id=agent.id)
    uploaded = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("产调.png", png, "image/png")},
        data={"stage": "dispatch", "category": "property_survey"},
        headers=ORIGIN,
    )
    assert uploaded.status_code == 201, uploaded.text

    summary = client.get(f"{ORDERS}/{order['id']}/attachments", headers=ORIGIN)
    assert summary.status_code == 200, summary.text
    body = summary.json()
    assert body["total"] == 1
    assert len(body["stages"]) == 6
    dispatch = next(item for item in body["stages"] if item["stage"] == "dispatch")
    assert dispatch["total"] == 1
    assert dispatch["categories"] == {"property_survey": 1}

    bad_slot = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("错阶段.png", png, "image/png")},
        data={"stage": "sign", "category": "id_card"},
        headers=ORIGIN,
    )
    assert bad_slot.status_code == 422
    assert bad_slot.json()["code"] == 42237
    assert "category" in bad_slot.json()["fieldErrors"]

    unknown_stage = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("未分类.png", png, "image/png")},
        data={"stage": "unknown", "category": "other"},
        headers=ORIGIN,
    )
    assert unknown_stage.status_code == 422
    assert unknown_stage.json()["code"] == 42237

    missing_stage = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("缺阶段.png", png, "image/png")},
        data={"category": "id_card"},
        headers=ORIGIN,
    )
    assert missing_stage.status_code == 422

    admin_order = _create_order(client)
    _login(client, account="viewer", password="Viewer@12345")
    own_upload = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("销售补传.png", png, "image/png")},
        data={"stage": "dispatch", "category": "id_card"},
        headers=ORIGIN,
    )
    assert own_upload.status_code == 201, own_upload.text
    assert client.get(f"{ORDERS}/{order['id']}/attachments", headers=ORIGIN).status_code == 200

    sales_sign = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("越阶段.png", png, "image/png")},
        data={"stage": "sign", "category": "contract"},
        headers=ORIGIN,
    )
    assert sales_sign.status_code == 403
    assert sales_sign.json()["code"] == 40301

    forbidden = client.post(
        f"{ORDERS}/{admin_order['id']}/attachments",
        files={"file": ("越权.png", png, "image/png")},
        data={"stage": "dispatch", "category": "other"},
        headers=ORIGIN,
    )
    assert forbidden.status_code == 403
    assert forbidden.json()["code"] == 40301
    assert (
        client.get(f"{ORDERS}/{admin_order['id']}/attachments", headers=ORIGIN).status_code == 403
    )


def test_attachment_long_categories_fit(client, order_env):
    """入库/放款阶段分类键超过 16 字符时仍可落库（0016）。"""
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 4
    order = _signed_order(client, order_env)

    approval_upload = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("抵押登记申请书.png", png, "image/png")},
        data={"stage": "approval", "category": "mortgage_application"},
        headers=ORIGIN,
    )
    assert approval_upload.status_code == 201, approval_upload.text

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
            "disbursement_amount": "2000000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text

    disbursed_upload = client.post(
        f"{ORDERS}/{order['id']}/attachments",
        files={"file": ("抵押证.png", png, "image/png")},
        data={"stage": "disbursed", "category": "mortgage_certificate"},
        headers=ORIGIN,
    )
    assert disbursed_upload.status_code == 201, disbursed_upload.text
    summary = client.get(f"{ORDERS}/{order['id']}/attachments", headers=ORIGIN)
    assert summary.status_code == 200, summary.text
    stages = {item["stage"]: item for item in summary.json()["stages"]}
    assert stages["approval"]["categories"] == {"mortgage_application": 1}
    assert stages["disbursed"]["categories"] == {"mortgage_certificate": 1}


def test_attachment_all_categories_upload(client, order_env, tmp_path, monkeypatch):
    """17 个“阶段×分类”组合全部可落库，覆盖 20 字符长分类键。"""
    monkeypatch.setattr(settings, "order_attachment_dir", str(tmp_path / "attachments"))
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 4
    order = _create_order(client)
    slots = [
        ("dispatch", "id_card"),
        ("dispatch", "property"),
        ("dispatch", "property_survey"),
        ("dispatch", "credit"),
        ("dispatch", "social_security"),
        ("dispatch", "other"),
        ("sign", "contract"),
        ("sign", "income_proof"),
        ("sign", "other"),
        ("approval", "mortgage_application"),
        ("approval", "loan_contract"),
        ("approval", "other"),
        ("disbursed", "receipt"),
        ("disbursed", "new_property"),
        ("disbursed", "property_survey"),
        ("disbursed", "mortgage_certificate"),
        ("disbursed", "other"),
    ]
    for stage, category in slots:
        response = client.post(
            f"{ORDERS}/{order['id']}/attachments",
            files={"file": (f"{stage}-{category}.png", png, "image/png")},
            data={"stage": stage, "category": category},
            headers=ORIGIN,
        )
        assert response.status_code == 201, (stage, category, response.text)
        assert response.json()["stage"] == stage
        assert response.json()["category"] == category

    summary = client.get(f"{ORDERS}/{order['id']}/attachments", headers=ORIGIN).json()
    assert summary["total"] == len(slots)
    assert {item["stage"]: item["total"] for item in summary["stages"] if item["total"]} == {
        "dispatch": 6,
        "sign": 3,
        "approval": 3,
        "disbursed": 5,
    }

    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN).json()
    names = [item["original_name"] for item in detail["attachments"]]
    assert names[0] == "disbursed-other.png", "附件按上传时间倒序展示"
    assert names[-1] == "dispatch-id_card.png"


def test_list_orders_default_page_size_is_8(client, order_env):
    response = client.get(ORDERS, headers=ORIGIN)
    assert response.status_code == 200, response.text
    assert response.json()["page_size"] == 8


def test_list_orders_sorted_by_stage_then_appointment_time(client, order_env):
    """名册阶段顺序优先于预约时间与更新时间；跨阶段分页仍保持同一顺序。"""
    db: Session = order_env["db"]
    done_source = _disbursed_order(client, order_env)
    completed = client.post(f"{ORDERS}/{done_source['id']}/complete", headers=ORIGIN)
    assert completed.status_code == 200, completed.text

    cancelled = _create_order(client)
    cancelled_resp = client.post(
        f"{ORDERS}/{cancelled['id']}/cancel",
        json={"reason": "排序测试取消"},
        headers=ORIGIN,
    )
    assert cancelled_resp.status_code == 200, cancelled_resp.text

    stage_orders = [
        ("dispatch", _create_order(client)),
        ("sign", _create_order(client)),
        ("approval", _signed_order(client, order_env)),
        ("disbursed", _disbursed_order(client, order_env)),
        ("done", completed.json()),
        ("cancelled", cancelled_resp.json()),
    ]
    _dispatch(client, stage_orders[1][1]["id"], order_env)
    schedules = {
        "dispatch": (TODAY + timedelta(days=5), time(16, 0)),
        "sign": (TODAY - timedelta(days=2), time(9, 0)),
        "approval": (TODAY + timedelta(days=2), time(12, 0)),
        "disbursed": (TODAY - timedelta(days=4), time(8, 0)),
        "done": (TODAY, time(10, 0)),
        "cancelled": (TODAY - timedelta(days=6), time(23, 0)),
    }
    updated_base = datetime(2026, 1, 1, tzinfo=UTC)
    for index, (stage, order) in enumerate(stage_orders):
        day, clock = schedules[stage]
        db.execute(
            update(MortgageOrder)
            .where(MortgageOrder.id == order["id"])
            .values(
                appointment_date=day,
                appointment_time=clock,
                updated_at=updated_base + timedelta(days=index),
            )
        )
    db.commit()

    expected_stages = ["dispatch", "sign", "approval", "disbursed", "done", "cancelled"]
    expected_ids = [order["id"] for _, order in stage_orders]
    response = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert response.status_code == 200, response.text
    body = response.json()
    assert [item["stage"] for item in body["items"]] == expected_stages
    assert [item["id"] for item in body["items"]] == expected_ids

    paged_ids: list[int] = []
    for page in (1, 2, 3):
        paged = client.get(f"{ORDERS}?page={page}&page_size=2", headers=ORIGIN)
        assert paged.status_code == 200, paged.text
        assert paged.json()["total"] == len(stage_orders)
        paged_ids.extend(item["id"] for item in paged.json()["items"])
    assert paged_ids == expected_ids


def test_list_orders_same_stage_sorted_by_appointment_ascending(client, order_env):
    """同阶段按预约日期、时间升序；同值按 id 倒序，缺失时间排在同日之后。"""
    db: Session = order_env["db"]
    orders = [_create_order(client) for _ in range(7)]
    schedules = [
        (TODAY - timedelta(days=1), time(16, 0)),
        (TODAY + timedelta(days=1), time(8, 0)),
        (TODAY, time(9, 0)),
        (TODAY, time(15, 0)),
        (TODAY, None),
        (TODAY, time(12, 0)),
        (TODAY, time(12, 0)),
    ]
    updated_base = datetime(2026, 2, 1, tzinfo=UTC)
    for index, (order, (day, clock)) in enumerate(zip(orders, schedules, strict=True)):
        db.execute(
            update(MortgageOrder)
            .where(MortgageOrder.id == order["id"])
            .values(
                appointment_date=day,
                appointment_time=clock,
                updated_at=updated_base + timedelta(days=index),
            )
        )
    db.commit()

    expected_ids = [
        orders[0]["id"],
        orders[2]["id"],
        orders[6]["id"],
        orders[5]["id"],
        orders[3]["id"],
        orders[4]["id"],
        orders[1]["id"],
    ]
    response = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["items"]] == expected_ids


def test_list_orders_approval_stage_mixes_results_by_appointment_for_ops(client, order_env):
    """跟单首页无筛选时按 stage=approval 取数：审批结果不同不改变同阶段预约时间升序。"""
    db: Session = order_env["db"]
    pending = _signed_order(client, order_env)
    approved = _approved_order(client, order_env)
    rejected_base = _signed_order(client, order_env)
    rejected_resp = client.post(
        f"{ORDERS}/{rejected_base['id']}/approval",
        json=_approval_payload(approval_result="rejected", approval_amount="0"),
        headers=ORIGIN,
    )
    assert rejected_resp.status_code == 200, rejected_resp.text
    rejected = rejected_resp.json()
    schedules = {
        approved["id"]: (TODAY, time(9, 0)),
        rejected["id"]: (TODAY, time(10, 0)),
        pending["id"]: (TODAY, time(11, 0)),
    }
    for order_id, (day, clock) in schedules.items():
        db.execute(
            update(MortgageOrder)
            .where(MortgageOrder.id == order_id)
            .values(appointment_date=day, appointment_time=clock)
        )
    db.commit()

    response = client.get(f"{ORDERS}?scope=ops&stage=approval&page=1&page_size=4", headers=ORIGIN)
    assert response.status_code == 200, response.text
    items = response.json()["items"]
    assert [item["id"] for item in items] == [approved["id"], rejected["id"], pending["id"]]
    assert [item["approval_result"] for item in items] == ["approved", "rejected", "pending"]

    unapproved = client.get(
        f"{ORDERS}?scope=ops&phase=approval_unapproved&page_size=10", headers=ORIGIN
    )
    assert [item["id"] for item in unapproved.json()["items"]] == [rejected["id"], pending["id"]]
    disburse = client.get(
        f"{ORDERS}?scope=ops&phase=pending_disbursement&page_size=10", headers=ORIGIN
    )
    assert [item["id"] for item in disburse.json()["items"]] == [approved["id"]]


def test_reassignment_requires_approval_and_resets_policy(client, order_env):
    order = _signed_order(client, order_env)
    db: Session = order_env["db"]
    second_branch = BankBranch(
        bank_id=db.get(BankBranch, order_env["branch_id"]).bank_id,
        name="测试第二支行",
        full_name="测试按揭银行测试第二支行",
        level="branch",
        city="上海",
        district="徐汇区",
        phone="021-11111111",
        status="active",
    )
    db.add(second_branch)
    db.flush()
    second_officer = LoanOfficer(
        branch_id=second_branch.id,
        name="测试信贷员乙",
        phone="13800008888",
        status="active",
    )
    db.add(second_officer)
    db.commit()

    payload = {
        "to_branch_id": second_branch.id,
        "to_officer_id": second_officer.id,
        "reason": "客户指定支行",
    }
    first = client.post(f"{ORDERS}/{order['id']}/reassignments", json=payload, headers=ORIGIN)
    assert first.status_code == 201, first.text
    assert first.json()["status"] == "pending"
    duplicate = client.post(f"{ORDERS}/{order['id']}/reassignments", json=payload, headers=ORIGIN)
    assert duplicate.status_code == 409

    approved = client.post(
        f"{ORDERS}/{order['id']}/reassignments/{first.json()['id']}/approve",
        json={"note": "同意"},
        headers=ORIGIN,
    )
    assert approved.status_code == 200, approved.text
    body = approved.json()
    assert body["bank_branch_id"] == second_branch.id
    assert body["bank_branch_name"] == "测试第二支行"
    assert body["officer_name"] == "测试信贷员乙"
    assert body["policy_snapshot"] is None
    assert body["business_confirm"] == "pending"

    db.expire_all()
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order["id"]))
    assert finance.commission_locked is True
    assert finance.archive_ready is False


def test_order_number_is_sequential_per_month(client, order_env):
    first = _signed_order(client, order_env)
    second = _signed_order(client, order_env)
    month = TODAY.strftime("%Y%m")
    assert first["order_no"] == f"JK{month}001"
    assert second["order_no"] == f"JK{month}002"
    db: Session = order_env["db"]
    sequence = db.scalar(select(OrderNumberSequence).where(OrderNumberSequence.year_month == month))
    assert sequence is not None
    assert sequence.last_seq == 2


def test_preview_next_number_reflects_latest(client, order_env):
    month = TODAY.strftime("%Y%m")
    preview = client.get(
        f"{ORDERS}/next-number", params={"sign_date": TODAY.isoformat()}, headers=ORIGIN
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["order_no"] == f"JK{month}001"

    _signed_order(client, order_env)
    preview = client.get(
        f"{ORDERS}/next-number", params={"sign_date": TODAY.isoformat()}, headers=ORIGIN
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["order_no"] == f"JK{month}002"


def test_sign_confirm_accepts_manual_order_no(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    month = TODAY.strftime("%Y%m")
    manual = f"JK{month}007"
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(order_no=manual),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["order_no"] == manual
    assert data["finance_order_no"] == f"FD-{manual}"
    db: Session = order_env["db"]
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order["id"]))
    assert finance is not None
    assert finance.order_no == f"FD-{manual}"


def test_auto_number_skips_manual_number(client, order_env):
    month = TODAY.strftime("%Y%m")
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    manual = f"JK{month}007"
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(order_no=manual),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text

    auto = _signed_order(client, order_env)
    assert auto["order_no"] == f"JK{month}008"
    db: Session = order_env["db"]
    sequence = db.scalar(select(OrderNumberSequence).where(OrderNumberSequence.year_month == month))
    assert sequence is not None
    assert sequence.last_seq == 8


def test_sign_confirm_rejects_invalid_order_no(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)

    malformed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(order_no="JK2026"),
        headers=ORIGIN,
    )
    assert malformed.status_code == 422

    wrong_month = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(order_no="JK199901001"),
        headers=ORIGIN,
    )
    assert wrong_month.status_code == 422
    assert wrong_month.json()["code"] == 42233


def test_sign_confirm_rejects_duplicate_order_no(client, order_env):
    first = _signed_order(client, order_env)
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    duplicate = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(order_no=first["order_no"]),
        headers=ORIGIN,
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == 40932


def test_sign_confirm_persists_all_customer_fields(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            customer_name="测试客户乙",
            customer_phone="13900002222",
            customer_id_card="310101199202029999",
            marriage="离异",
            work_type="灵活就业",
            special_note="签单确认补录",
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    signed = response.json()
    detail = client.get(f"{ORDERS}/{signed['order_no']}", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    data = detail.json()
    assert data["customer_name"] == "测试客户乙"
    assert data["customer_phone"] == "13900002222"
    assert data["customer_id_card"] == "310101199202029999"
    assert data["marriage"] == "离异"
    assert data["work_type"] == "灵活就业"
    assert data["special_note"] == "签单确认补录"

    cleared = _signed_order(client, order_env)
    cleared_detail = client.get(f"{ORDERS}/{cleared['order_no']}", headers=ORIGIN)
    assert cleared_detail.status_code == 200, cleared_detail.text
    cleared_data = cleared_detail.json()
    assert cleared_data["customer_phone"] == "13800001111"
    assert cleared_data["special_note"] == "演示假数据"


def test_sign_confirm_requires_property_address(client, order_env):
    """029：物业地址签单确认必填，缺失/空白/过短/过长均返回 422。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    endpoint = f"{ORDERS}/{order['id']}/sign-confirm"

    missing = _sign_payload()
    missing.pop("property_address")
    response = client.post(endpoint, json=missing, headers=ORIGIN)
    assert response.status_code == 422, response.text
    assert response.json()["fieldErrors"]["property_address"] == "该字段为必填项"

    blank = client.post(endpoint, json=_sign_payload(property_address="   "), headers=ORIGIN)
    assert blank.status_code == 422, blank.text
    assert blank.json()["fieldErrors"]["property_address"] == "长度不能少于 2 个字符"

    short = client.post(endpoint, json=_sign_payload(property_address="沪"), headers=ORIGIN)
    assert short.status_code == 422, short.text
    assert short.json()["fieldErrors"]["property_address"] == "长度不能少于 2 个字符"

    long = client.post(endpoint, json=_sign_payload(property_address="沪" * 201), headers=ORIGIN)
    assert long.status_code == 422, long.text
    assert long.json()["fieldErrors"]["property_address"] == "长度不能超过 200 个字符"


def test_sign_confirm_persists_property_address(client, order_env):
    """029：物业地址 trim 后落库，详情/列表/审计快照均可读到。"""
    db: Session = order_env["db"]
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(property_address="  上海市浦东新区测试路 1 号 101 室  "),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    signed = response.json()
    assert signed["property_address"] == "上海市浦东新区测试路 1 号 101 室"

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.property_address == "上海市浦东新区测试路 1 号 101 室"

    detail = client.get(f"{ORDERS}/{signed['order_no']}", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    assert detail.json()["property_address"] == "上海市浦东新区测试路 1 号 101 室"

    listed = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert listed.status_code == 200, listed.text
    item = next(item for item in listed.json()["items"] if item["id"] == order["id"])
    assert item["property_address"] == "上海市浦东新区测试路 1 号 101 室"

    audit = _audit_logs(db, "order.sign_confirm")[-1]
    assert audit.before_json["property_address"] is None
    assert audit.after_json["property_address"] == "上海市浦东新区测试路 1 号 101 室"


def test_sign_confirm_accepts_negative_cost(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            has_cost=True,
            cost_amount="-5000.00",
            cost_note="渠道补贴",
            order_no=f"JK{TODAY:%Y%m}{uuid4().int % 900_000 + 100_000}",
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    assert response.json()["cost_amount"] == "-5000.00"
    finance = order_env["db"].scalar(
        select(FinanceOrder).where(FinanceOrder.order_id == order["id"])
    )
    assert finance is not None
    assert finance.other_cost == Decimal("-5000.00")


def test_combo_split_flows_through_approval_and_disbursement(client, order_env):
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
        ),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text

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
    approved_data = approved.json()
    assert approved_data["approval_amount"] == "2500000.00"
    assert approved_data["approval_commercial_amount"] == "1800000.00"
    assert approved_data["approval_fund_amount"] == "700000.00"

    disbursed = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "amount_consistent": True,
            "disbursement_amount": "2500000.00",
            "disbursement_commercial_amount": "1800000.00",
            "disbursement_fund_amount": "700000.00",
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    disbursed_data = disbursed.json()
    assert disbursed_data["disbursement_amount"] == "2500000.00"
    assert disbursed_data["disbursement_commercial_amount"] == "1800000.00"
    assert disbursed_data["disbursement_fund_amount"] == "700000.00"

    db: Session = order_env["db"]
    approval_log = _audit_logs(db, "order.approval")[-1]
    assert approval_log.after_json["approval_commercial_amount"] == "1800000.00"
    assert approval_log.after_json["approval_fund_amount"] == "700000.00"
    disbursement_log = _audit_logs(db, "order.disbursement")[-1]
    assert disbursement_log.after_json["disbursement_commercial_amount"] == "1800000.00"
    assert disbursement_log.after_json["disbursement_fund_amount"] == "700000.00"


@pytest.mark.parametrize(
    ("loan_method", "commercial", "fund"),
    [("商贷", "1800000.00", "0"), ("公积金", "0", "1800000.00")],
)
def test_pure_loan_split_flows_through_approval_and_disbursement(
    client, order_env, loan_method, commercial, fund
):
    """纯贷不传拆分时，审批/放款仍按贷款方式补全商贷/公积金（027）。"""
    order = _create_order(client, loan_method=loan_method, loan_amount="1800000.00")
    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(loan_method=loan_method, loan_amount="1800000.00"),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    assert Decimal(signed.json()["commercial_loan_amount"]) == Decimal(commercial)
    assert Decimal(signed.json()["fund_loan_amount"]) == Decimal(fund)

    approved = client.post(
        f"{ORDERS}/{order['id']}/approval",
        json=_approval_payload(approval_amount="1800000.00"),
        headers=ORIGIN,
    )
    assert approved.status_code == 200, approved.text
    assert Decimal(approved.json()["approval_commercial_amount"]) == Decimal(commercial)
    assert Decimal(approved.json()["approval_fund_amount"]) == Decimal(fund)

    disbursed = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "amount_consistent": True,
            "disbursement_amount": "1800000.00",
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    assert Decimal(disbursed.json()["disbursement_commercial_amount"]) == Decimal(commercial)
    assert Decimal(disbursed.json()["disbursement_fund_amount"]) == Decimal(fund)


def test_sign_confirm_changes_store_agent_and_sales(client, order_env):
    db: Session = order_env["db"]
    # 门店归新销售人所有，签单同时更换销售人、门店与经纪人才能通过归属校验。
    store, agent = _store_with_agent(db, 2, "签单门店", "签单经纪人")

    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(store_id=store.id, agent_id=agent.id, sales_id=2),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["store_id"] == store.id
    assert body["store_name"] == store.name
    assert body["agent_id"] == agent.id
    assert body["agent_name"] == agent.name
    assert body["sales_id"] == 2

    # 归属变更是提成口径变更，审计必须记录门店/经纪人/销售人的前后值。
    audit = _audit_logs(db, "order.sign_confirm")[-1]
    before_json, after_json = audit.before_json, audit.after_json
    assert {"store_id", "agent_id", "sales_id"} <= set(before_json)
    assert {"store_id", "agent_id", "sales_id"} <= set(after_json)
    assert before_json["store_id"] != store.id
    assert after_json["store_id"] == store.id
    assert after_json["agent_id"] == agent.id
    assert after_json["sales_id"] == 2


def test_sign_confirm_rejects_store_not_owned_by_new_sales(client, order_env):
    """只改销售人、不改门店时，门店必须归新销售人所有。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            store_id=order_env["store_id"],
            agent_id=order_env["agent_id"],
            sales_id=2,
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42243
    assert body["fieldErrors"]["store_id"] == "门店须为所选销售人本人维护"


def test_sign_confirm_rejects_legacy_store_sales_mismatch(client, order_env):
    """历史订单销售人与门店归属不一致时，签单确认不得放行。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    db: Session = order_env["db"]
    db.execute(
        update(MortgageOrder)
        .where(MortgageOrder.id == order["id"])
        .values(sales_id=2, sales_name="李四")
    )
    db.commit()

    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42243
    assert body["fieldErrors"]["store_id"] == "门店须为所选销售人本人维护"


def test_sign_confirm_rejects_disabled_store_after_dispatch(client, order_env):
    """门店在派单后被停用，未改门店的签单确认也必须重新校验状态。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    db: Session = order_env["db"]
    db.execute(
        update(MerchantStore)
        .where(MerchantStore.id == order_env["store_id"])
        .values(status="disabled")
    )
    db.commit()

    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42230
    assert body["fieldErrors"]["store_id"] == "门店已停用"


def test_sign_confirm_allows_unchanged_disabled_agent(client, order_env):
    """028：未改动的历史经纪人停用不再阻塞签单确认。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    db: Session = order_env["db"]
    db.execute(
        update(MerchantAgent)
        .where(MerchantAgent.id == order_env["agent_id"])
        .values(status="disabled")
    )
    db.commit()

    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    assert response.json()["agent_id"] == order_env["agent_id"]


def test_sign_confirm_rejects_explicit_disabled_agent(client, order_env):
    """显式提交停用经纪人时仍按启用/门店归属校验返回 422。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    db: Session = order_env["db"]
    db.execute(
        update(MerchantAgent)
        .where(MerchantAgent.id == order_env["agent_id"])
        .values(status="disabled")
    )
    db.commit()

    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(agent_id=order_env["agent_id"]),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42230
    assert body["fieldErrors"]["agent_id"] == "经纪人已停用"


def test_combo_policy_uses_commercial_amount(client, order_env):
    order = _create_order(
        client,
        loan_method="组合贷",
        loan_amount="2500000.00",
        commercial_loan_amount="1800000.00",
        fund_loan_amount="700000.00",
    )
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            loan_method="组合贷",
            loan_amount="2500000.00",
            commercial_loan_amount="1800000.00",
            fund_loan_amount="700000.00",
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    # 测试政策对私 6.5‰，基数应为商贷 180 万，而不是总额 250 万。
    assert Decimal(body["sales_policy_amount"]) == Decimal("11700.00")


def test_sign_confirm_combo_requires_split(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(loan_method="组合贷", loan_amount="2500000.00"),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    data = response.json()
    assert data["code"] == 42234
    assert "commercial_loan_amount" in data["fieldErrors"]


def test_sign_confirm_pure_loan_rejects_opposite_split(client, order_env):
    """纯商贷不允许填公积金金额，纯公积金不允许填商贷金额（020 验收#13）。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    extra_fund = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(loan_method="商贷", fund_loan_amount="100000.00"),
        headers=ORIGIN,
    )
    assert extra_fund.status_code == 422, extra_fund.text
    assert extra_fund.json()["code"] == 42234
    assert "fund_loan_amount" in extra_fund.json()["fieldErrors"]

    extra_commercial = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(loan_method="公积金", commercial_loan_amount="100000.00"),
        headers=ORIGIN,
    )
    assert extra_commercial.status_code == 422, extra_commercial.text
    assert extra_commercial.json()["code"] == 42234
    assert "commercial_loan_amount" in extra_commercial.json()["fieldErrors"]


def test_sign_confirm_pure_fund_uses_zero_policy_base(client, order_env):
    """纯公积金没有商贷金额：政策基数为 0，阶段/特别政策不参与，政策合计为 0。"""
    order = _create_order(client, loan_method="公积金", loan_amount="2000000.00")
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            loan_method="公积金",
            loan_amount="2000000.00",
            sales_stage_applied=True,
            sales_special_applied=True,
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert Decimal(data["sales_policy_amount"]) == Decimal("0.00")
    assert data["sales_policy_side"] == "pri"
    assert data["sales_policy_rate"] == "6.500"
    assert data["sales_stage_mode"] is None
    assert data["sales_stage_value"] is None
    assert data["sales_special_mode"] is None
    assert data["sales_special_value"] is None


def test_sign_confirm_updates_contract_and_loan_fields(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            contract_amount="3200000.00",
            loan_method="组合贷",
            loan_amount="2500000.00",
            commercial_loan_amount="1800000.00",
            fund_loan_amount="700000.00",
            loan_count="二套",
            multi_child=True,
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["contract_amount"] == "3200000.00"
    assert data["loan_method"] == "组合贷"
    assert data["loan_amount"] == "2500000.00"
    assert data["commercial_loan_amount"] == "1800000.00"
    assert data["fund_loan_amount"] == "700000.00"
    assert data["loan_count"] == "二套"
    assert data["multi_child"] is True


def test_sign_confirm_rejects_loan_above_contract(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(contract_amount="2000000.00", loan_amount="2500000.00"),
        headers=ORIGIN,
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42232


def test_sign_confirm_clears_optional_customer_fields(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            customer_phone=None,
            customer_id_card=None,
            marriage=None,
            work_type=None,
            special_note=None,
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["customer_phone"] is None
    assert data["customer_id_card"] is None
    assert data["marriage"] is None
    assert data["work_type"] is None
    assert data["special_note"] is None


def test_sign_confirm_rejects_bad_customer_formats(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(customer_phone="123", customer_id_card="BAD-ID"),
        headers=ORIGIN,
    )
    assert response.status_code == 422


def test_sign_confirm_rejects_undecided_supervision(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(supervision="暂不确定"),
        headers=ORIGIN,
    )
    assert response.status_code == 422
    assert "需选择" in response.json()["message"]


def test_invalid_transitions_and_validation(client, order_env):
    order = _create_order(client)

    early_sign = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert early_sign.status_code == 409

    _dispatch(client, order["id"], order_env)
    early_confirm = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert early_confirm.status_code == 409

    bad_cost = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(has_cost=False, cost_amount="100.00"),
        headers=ORIGIN,
    )
    assert bad_cost.status_code == 422

    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert signed.status_code == 200

    again_dispatch = client.patch(
        f"{ORDERS}/{order['id']}/dispatch",
        json=_dispatch_payload(order_env),
        headers=ORIGIN,
    )
    assert again_dispatch.status_code == 409

    early_disbursement = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": "100.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert early_disbursement.status_code == 409

    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200
    duplicate = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert duplicate.status_code == 409

    fresh = _create_order(client)
    _dispatch(client, fresh["id"], order_env)
    future_sign = client.post(
        f"{ORDERS}/{fresh['id']}/sign-confirm",
        json=_sign_payload(sign_date=(TODAY + timedelta(days=1)).isoformat()),
        headers=ORIGIN,
    )
    assert future_sign.status_code == 422

    missing = client.get(f"{ORDERS}/JK199901001", headers=ORIGIN)
    assert missing.status_code == 404
    assert missing.json()["code"] == 40420

    invalid_payload = client.post(
        ORDERS, json=_order_payload(loan_amount="4000000.00"), headers=ORIGIN
    )
    assert invalid_payload.status_code == 422


def test_business_confirm_requires_owner_and_valid_transition(client, order_env):
    order = _signed_order(client, order_env)
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text

    # 非报单销售且无 case.update 权限：禁止确认/驳回他人订单。
    _login(client, "viewer", "Viewer@12345")
    forbidden = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "rejected", "reason": "越权尝试"},
        headers=ORIGIN,
    )
    assert forbidden.status_code == 403
    assert forbidden.json()["code"] == 40301

    _login(client)
    rejected = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "rejected", "reason": "资料不齐"},
        headers=ORIGIN,
    )
    assert rejected.status_code == 200, rejected.text
    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text

    # 已确认后不允许重复确认，也不允许回退为待确认或驳回。
    assert (
        client.post(
            f"{ORDERS}/{order['id']}/business-confirm",
            json={"result": "confirmed"},
            headers=ORIGIN,
        ).status_code
        == 409
    )
    assert (
        client.post(
            f"{ORDERS}/{order['id']}/business-confirm",
            json={"result": "pending"},
            headers=ORIGIN,
        ).status_code
        == 409
    )
    assert (
        client.post(
            f"{ORDERS}/{order['id']}/business-confirm",
            json={"result": "rejected", "reason": "重复驳回"},
            headers=ORIGIN,
        ).status_code
        == 409
    )


def test_business_confirm_requires_agent_and_allows_supplement(client, order_env):
    """028：无经纪人可签单，但业务确认必须补充；驳回/撤销驳回不强制。"""
    db: Session = order_env["db"]
    order = _signed_order_without_agent(client, order_env)
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text

    missing = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert missing.status_code == 422, missing.text
    assert missing.json()["code"] == 42230
    assert missing.json()["fieldErrors"]["agent_id"] == "对接经纪人必填"

    rejected = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "rejected", "reason": "资料不齐"},
        headers=ORIGIN,
    )
    assert rejected.status_code == 200, rejected.text
    revoked = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "pending"},
        headers=ORIGIN,
    )
    assert revoked.status_code == 200, revoked.text

    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed", "agent_id": order_env["agent_id"]},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    body = confirmed.json()
    agent = db.get(MerchantAgent, order_env["agent_id"])
    assert agent is not None
    assert body["agent_id"] == agent.id
    assert body["agent_name"] == agent.name

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.agent_id == agent.id
    audit = _audit_logs(db, "order.business_confirm")[-1]
    assert audit.before_json["agent_id"] is None
    assert audit.after_json["agent_id"] == agent.id


def test_business_confirm_allows_agent_when_legacy_order_has_no_store(client, order_env):
    """存量订单门店为空时，业务确认仍可补选任意启用经纪人写入（028 审查修复的接口前提）。

    023 之前签单的订单可能没有 store_id；前端据此不按门店过滤名册，后端也不做门店归属校验，
    否则这些订单会因名册为空永久卡住归档、结算与绩效。
    """
    db: Session = order_env["db"]
    other_store, other_agent = _store_with_agent(db, 2, "无门店订单经纪人门店", "无门店订单经纪人")
    order = _signed_order(client, order_env)
    db.execute(update(MortgageOrder).where(MortgageOrder.id == order["id"]).values(store_id=None))
    db.commit()
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text

    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed", "agent_id": other_agent.id},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["agent_id"] == other_agent.id
    assert confirmed.json()["store_id"] is None


def test_business_confirm_can_change_agent(client, order_env):
    """028：业务确认待确认时可将经纪人更换为本门店另一名启用经纪人。"""
    db: Session = order_env["db"]
    replacement = MerchantAgent(
        store_id=order_env["store_id"],
        name="业务确认替换经纪人",
        phone="13800006666",
        status="active",
    )
    db.add(replacement)
    db.commit()
    db.refresh(replacement)

    order = _signed_order(client, order_env)
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed", "agent_id": replacement.id},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    body = confirmed.json()
    assert body["agent_id"] == replacement.id
    assert body["agent_name"] == replacement.name

    audit = _audit_logs(db, "order.business_confirm")[-1]
    assert audit.before_json["agent_id"] == order_env["agent_id"]
    assert audit.after_json["agent_id"] == replacement.id


def test_business_confirm_rejects_agent_from_other_store(client, order_env):
    """028：业务确认只能选订单门店下的经纪人。"""
    db: Session = order_env["db"]
    other_store, other_agent = _store_with_agent(db, 2, "业务确认其他门店", "业务确认其他经纪人")
    assert other_store.id != order_env["store_id"]
    order = _signed_order(client, order_env)
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    response = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed", "agent_id": other_agent.id},
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    assert response.json()["fieldErrors"]["agent_id"] == "经纪人不在所选门店"


def test_business_confirm_rejects_existing_disabled_agent(client, order_env):
    """028：未重新选择时也要校验现有经纪人，停用档案不能确认通过。"""
    db: Session = order_env["db"]
    order = _signed_order(client, order_env)
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    db.execute(
        update(MerchantAgent)
        .where(MerchantAgent.id == order_env["agent_id"])
        .values(status="disabled")
    )
    db.commit()
    response = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == 42230
    assert response.json()["fieldErrors"]["agent_id"] == "经纪人已停用"


def test_business_confirm_allows_unapproved_order_but_keeps_finance_locked(client, order_env):
    """033 B1：未通过单可确认/驳回/撤销驳回；确认不得解锁归档与佣金，且仍不能放款。"""
    db: Session = order_env["db"]
    order = _signed_order(client, order_env)

    # 未登记审批（approval_result=pending）仍不可业务确认。
    pending_confirm = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert pending_confirm.status_code == 409, pending_confirm.text
    assert pending_confirm.json()["code"] == 40930

    rejected_approval = client.post(
        f"{ORDERS}/{order['id']}/approval",
        json=_approval_payload(approval_result="rejected", approval_amount="0"),
        headers=ORIGIN,
    )
    assert rejected_approval.status_code == 200, rejected_approval.text
    assert rejected_approval.json()["business_confirm"] == "pending"

    # 未通过单：驳回 → 撤销驳回 → 确认三路都可走。
    rejected = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "rejected", "reason": "审批未通过，销售驳回"},
        headers=ORIGIN,
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["business_confirm"] == "rejected"

    revoked = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "pending"},
        headers=ORIGIN,
    )
    assert revoked.status_code == 200, revoked.text
    assert revoked.json()["business_confirm"] == "pending"

    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["business_confirm"] == "confirmed"

    db.expire_all()
    finance = db.scalar(select(FinanceOrder).where(FinanceOrder.order_id == order["id"]))
    assert finance is not None
    assert finance.archive_ready is False
    assert finance.commission_locked is True

    # 未通过单无放款资格：确认后仍不能登记放款。
    disburse = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": "1000000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert disburse.status_code == 409, disburse.text
    assert disburse.json()["code"] == 40930


def test_rejected_approval_in_needs_confirm_and_reregistration_resets(client, order_env):
    """033 B1：未通过单进入待办；重新登记通过后 business_confirm 重置 pending 须重新确认。"""
    order = _signed_order(client, order_env)
    rejected_approval = client.post(
        f"{ORDERS}/{order['id']}/approval",
        json=_approval_payload(approval_result="rejected", approval_amount="0"),
        headers=ORIGIN,
    )
    assert rejected_approval.status_code == 200, rejected_approval.text

    assert client.get(f"{ORDERS}?needs_confirm=true", headers=ORIGIN).json()["total"] == 1
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["pending_confirm"] == 1

    rejected = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "rejected", "reason": "确认未通过"},
        headers=ORIGIN,
    )
    assert rejected.status_code == 200, rejected.text
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["pending_confirm"] == 1

    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    assert client.get(f"{ORDERS}?needs_confirm=true", headers=ORIGIN).json()["total"] == 0
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["pending_confirm"] == 0

    # 跟单重新登记批复通过：销售需重新确认。
    reapproved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert reapproved.status_code == 200, reapproved.text
    body = reapproved.json()
    assert body["approval_result"] == "approved"
    assert body["business_confirm"] == "pending"
    assert body["business_confirmed_by_name"] is None
    assert body["business_confirmed_at"] is None
    assert client.get(f"{ORDERS}?needs_confirm=true", headers=ORIGIN).json()["total"] == 1
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["pending_confirm"] == 1


def test_disbursement_date_must_be_between_approval_and_today(client, order_env):
    order = _signed_order(client, order_env)
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text

    before_approval = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": (TODAY - timedelta(days=1)).isoformat(),
            "amount_consistent": True,
            "disbursement_amount": "2000000.00",
        },
        headers=ORIGIN,
    )
    assert before_approval.status_code == 422
    assert before_approval.json()["code"] == 42238

    future = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": (TODAY + timedelta(days=1)).isoformat(),
            "amount_consistent": True,
            "disbursement_amount": "2000000.00",
        },
        headers=ORIGIN,
    )
    assert future.status_code == 422
    assert future.json()["code"] == 42231


def test_disbursement_amount_can_differ_from_approval(client, order_env):
    """033 B2：放款金额允许与审批金额不一致，勾选已核对即可登记；未勾选仍 42242。"""
    db: Session = order_env["db"]
    order = _approved_order(client, order_env)
    mismatch = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": "1900000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert mismatch.status_code == 200, mismatch.text
    body = mismatch.json()
    assert body["stage"] == "disbursed"
    assert Decimal(body["disbursement_amount"]) == Decimal("1900000.00")
    assert Decimal(body["approval_amount"]) == Decimal("2000000.00")

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.disbursement_amount == Decimal("1900000.00")
    log = _audit_logs(db, "order.disbursement")[-1]
    assert log.after_json["disbursement_amount"] == "1900000.00"

    unchecked_order = _approved_order(client, order_env)
    unchecked = client.post(
        f"{ORDERS}/{unchecked_order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": "2000000.00",
            "amount_consistent": False,
        },
        headers=ORIGIN,
    )
    assert unchecked.status_code == 422, unchecked.text
    assert unchecked.json()["code"] == 42242
    assert "amount_consistent" in unchecked.json()["fieldErrors"]
    db.expire_all()
    untouched = db.get(MortgageOrder, unchecked_order["id"])
    assert untouched is not None
    assert untouched.disbursement_amount is None

    for invalid in ("0", "-1.00"):
        invalid_order = _approved_order(client, order_env)
        invalid_response = client.post(
            f"{ORDERS}/{invalid_order['id']}/disbursement",
            json={
                "disbursement_date": TODAY.isoformat(),
                "disbursement_amount": invalid,
                "amount_consistent": True,
            },
            headers=ORIGIN,
        )
        assert invalid_response.status_code == 422, invalid_response.text
        assert invalid_response.json()["code"] == 42201
        assert "disbursement_amount" in invalid_response.json()["fieldErrors"]


def test_disbursement_recalculates_sales_policy_for_pure_commercial(client, order_env):
    """033 M1：纯商贷按放款商贷额重算返佣，审计记录签单→放款基数来源。"""
    db: Session = order_env["db"]
    order = _approved_order(client, order_env)
    assert Decimal(order["sales_policy_amount"]) == Decimal("13000.00")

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
    assert body["sales_policy_rate"] == "6.500"
    assert Decimal(body["sales_policy_amount"]) == Decimal("11700.00")

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.sales_policy_amount == Decimal("11700.00")
    log = _audit_logs(db, "order.disbursement")[-1]
    assert log.before_json["sales_policy_amount"] == "13000.00"
    assert log.after_json["sales_policy_amount"] == "11700.00"
    assert log.before_json["sales_policy_amount_base"] == "2000000.00"
    assert log.before_json["sales_policy_amount_base_source"] == "签单商贷额"
    assert log.after_json["sales_policy_amount_base"] == "1800000.00"
    assert log.after_json["sales_policy_amount_base_source"] == "放款商贷额"


def test_disbursement_keeps_legacy_locked_subsidy_for_old_order(client, order_env):
    """旧已签单订单若确实锁过员工补贴，放款重算仍保留，避免追溯改变已承诺应付。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(sales_policy_side="pub"),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text

    db: Session = order_env["db"]
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    stored.sales_pub_subsidy = True
    stored.sales_pub_subsidy_rate = Decimal("1.0")
    stored.sales_policy_amount = Decimal("15600.00")
    db.commit()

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
    # 6.8‰ × 180 万 + 1‰ × 180 万 = 14,040.00；不能按新口径变成 12,240.00。
    assert Decimal(body["sales_policy_amount"]) == Decimal("14040.00")


def test_disbursement_recalculates_sales_policy_for_combo_commercial(client, order_env):
    """033 M1：组合贷按放款商贷部分重算，公积金部分不计入返佣基数。"""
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
        ),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    assert Decimal(signed.json()["sales_policy_amount"]) == Decimal("11700.00")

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
    assert Decimal(disbursed.json()["sales_policy_amount"]) == Decimal("9750.00")

    db: Session = order_env["db"]
    log = _audit_logs(db, "order.disbursement")[-1]
    assert log.before_json["sales_policy_amount_base"] == "1800000.00"
    assert log.after_json["sales_policy_amount_base"] == "1500000.00"
    assert log.after_json["sales_policy_amount_base_source"] == "放款商贷额"


def test_disbursement_recalculates_sales_policy_for_pure_fund_to_zero(client, order_env):
    """033 M1：纯公积金放款商贷额为 0，返佣重算为 0。"""
    order = _create_order(client, loan_method="公积金", loan_amount="2000000.00")
    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(
            loan_method="公积金",
            loan_amount="2000000.00",
            sales_stage_applied=True,
            sales_special_applied=True,
        ),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    assert Decimal(signed.json()["sales_policy_amount"]) == Decimal("0.00")

    approved = client.post(
        f"{ORDERS}/{order['id']}/approval",
        json=_approval_payload(approval_amount="2000000.00"),
        headers=ORIGIN,
    )
    assert approved.status_code == 200, approved.text
    disbursed = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": TODAY.isoformat(),
            "disbursement_amount": "2000000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    assert Decimal(disbursed.json()["sales_policy_amount"]) == Decimal("0.00")

    db: Session = order_env["db"]
    log = _audit_logs(db, "order.disbursement")[-1]
    assert log.before_json["sales_policy_amount_base"] == "0"
    assert log.after_json["sales_policy_amount_base"] == "0"
    assert log.after_json["sales_policy_amount_base_source"] == "放款商贷额"


def _approved_order(client, env: dict) -> dict:
    order = _signed_order(client, env)
    response = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert response.status_code == 200, response.text
    return response.json()


def _disbursed_order(client, env: dict, *, confirm: bool = True) -> dict:
    order = _approved_order(client, env)
    if confirm:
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
            "disbursement_amount": "2000000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    return disbursed.json()


def _second_branch_officer(db: Session, env: dict) -> tuple[int, int]:
    branch = BankBranch(
        bank_id=db.get(BankBranch, env["branch_id"]).bank_id,
        name="测试第二支行",
        full_name="测试按揭银行测试第二支行",
        level="branch",
        city="上海",
        district="徐汇区",
        phone="021-11111111",
        status="active",
    )
    db.add(branch)
    db.flush()
    officer = LoanOfficer(
        branch_id=branch.id,
        name="测试信贷员乙",
        phone="13800008888",
        status="active",
    )
    db.add(officer)
    db.commit()
    return branch.id, officer.id


def _audit_logs(db: Session, action_code: str) -> list[AuditLog]:
    db.expire_all()
    return list(
        db.scalars(
            select(AuditLog).where(AuditLog.action_code == action_code).order_by(AuditLog.id)
        )
    )


def test_cancel_order_lifecycle_and_audit(client, order_env):
    db: Session = order_env["db"]
    order = _create_order(client)
    cancelled = client.post(
        f"{ORDERS}/{order['id']}/cancel",
        json={"reason": "客户临时取消看房"},
        headers=ORIGIN,
    )
    assert cancelled.status_code == 200, cancelled.text
    body = cancelled.json()
    assert body["stage"] == "cancelled"
    assert body["cancelled_at"] is not None
    assert body["cancel_reason"] == "客户临时取消看房"

    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    titles = [event["title"] for event in detail.json()["events"]]
    assert "取消订单" in titles

    logs = _audit_logs(db, "order.cancel")
    assert logs
    assert logs[-1].object_id == str(order["id"])
    assert logs[-1].before_json["stage"] == "dispatch"
    assert logs[-1].after_json["stage"] == "cancelled"

    repeat = client.post(
        f"{ORDERS}/{order['id']}/cancel", json={"reason": "重复取消"}, headers=ORIGIN
    )
    assert repeat.status_code == 409
    assert repeat.json()["code"] == 40930

    too_short = client.post(f"{ORDERS}/{order['id']}/cancel", json={"reason": "短"}, headers=ORIGIN)
    assert too_short.status_code == 422

    # 其他销售不能取消不属于自己的订单。
    _login(client, "viewer", "Viewer@12345")
    other_sales = client.post(
        f"{ORDERS}/{order['id']}/cancel", json={"reason": "越权取消"}, headers=ORIGIN
    )
    assert other_sales.status_code == 403
    _login(client)

    # 已派单（stage=sign）仍允许取消。
    dispatched = _create_order(client)
    _dispatch(client, dispatched["id"], order_env)
    sign_cancelled = client.post(
        f"{ORDERS}/{dispatched['id']}/cancel",
        json={"reason": "银行额度不足取消"},
        headers=ORIGIN,
    )
    assert sign_cancelled.status_code == 200, sign_cancelled.text
    assert sign_cancelled.json()["stage"] == "cancelled"

    # 审批通过后不允许取消。
    approved = _approved_order(client, order_env)
    after_approval = client.post(
        f"{ORDERS}/{approved['id']}/cancel", json={"reason": "审批后取消"}, headers=ORIGIN
    )
    assert after_approval.status_code == 409
    assert after_approval.json()["code"] == 40930


def test_cancel_reason_is_trimmed(client, order_env):
    """取消原因去首尾空格后校验，纯空格不得绕过 2 字下限。"""
    order = _create_order(client)
    blank = client.post(f"{ORDERS}/{order['id']}/cancel", json={"reason": "   "}, headers=ORIGIN)
    assert blank.status_code == 422

    padded = client.post(
        f"{ORDERS}/{order['id']}/cancel",
        json={"reason": "  客户临时取消  "},
        headers=ORIGIN,
    )
    assert padded.status_code == 200, padded.text
    assert padded.json()["cancel_reason"] == "客户临时取消"


def test_complete_order_requires_confirmed_and_disbursed(client, order_env):
    unconfirmed = _disbursed_order(client, order_env, confirm=False)
    assert unconfirmed["stage"] == "disbursed"
    assert unconfirmed["business_confirm"] == "pending"
    blocked = client.post(f"{ORDERS}/{unconfirmed['id']}/complete", headers=ORIGIN)
    assert blocked.status_code == 409
    assert blocked.json()["code"] == 40930

    confirmed = client.post(
        f"{ORDERS}/{unconfirmed['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    done = client.post(f"{ORDERS}/{unconfirmed['id']}/complete", headers=ORIGIN)
    assert done.status_code == 200, done.text
    body = done.json()
    assert body["stage"] == "done"
    assert body["completed_at"] is not None

    detail = client.get(f"{ORDERS}/{unconfirmed['id']}", headers=ORIGIN)
    titles = [event["title"] for event in detail.json()["events"]]
    assert "订单完结" in titles
    logs = _audit_logs(order_env["db"], "order.complete")
    assert logs
    assert logs[-1].after_json["stage"] == "done"

    assert client.post(f"{ORDERS}/{unconfirmed['id']}/complete", headers=ORIGIN).status_code == 409

    # 未放款（审批阶段）不允许完结。
    approval_stage = _approved_order(client, order_env)
    early = client.post(f"{ORDERS}/{approval_stage['id']}/complete", headers=ORIGIN)
    assert early.status_code == 409


def test_reassignment_guards_and_pending_blocks_disbursement(client, order_env):
    db: Session = order_env["db"]
    second_branch, second_officer = _second_branch_officer(db, order_env)
    payload = {
        "to_branch_id": second_branch,
        "to_officer_id": second_officer,
        "reason": "客户指定支行",
    }

    # 仅审批阶段（已签单）可申请改派。
    dispatched = _create_order(client)
    _dispatch(client, dispatched["id"], order_env)
    too_early = client.post(
        f"{ORDERS}/{dispatched['id']}/reassignments", json=payload, headers=ORIGIN
    )
    assert too_early.status_code == 409
    assert too_early.json()["code"] == 40930

    # 已放款订单不允许再申请改派。
    disbursed = _disbursed_order(client, order_env)
    assert disbursed["stage"] == "disbursed"
    disbursed_request = client.post(
        f"{ORDERS}/{disbursed['id']}/reassignments", json=payload, headers=ORIGIN
    )
    assert disbursed_request.status_code == 409

    # 待审批改派阻止放款；驳回后可继续放款。
    approval_stage = _approved_order(client, order_env)
    requested = client.post(
        f"{ORDERS}/{approval_stage['id']}/reassignments", json=payload, headers=ORIGIN
    )
    assert requested.status_code == 201, requested.text
    disbursement_payload = {
        "disbursement_date": TODAY.isoformat(),
        "amount_consistent": True,
        "disbursement_amount": "2000000.00",
    }
    blocked = client.post(
        f"{ORDERS}/{approval_stage['id']}/disbursement",
        json=disbursement_payload,
        headers=ORIGIN,
    )
    assert blocked.status_code == 409
    assert blocked.json()["code"] == 40932

    rejected = client.post(
        f"{ORDERS}/{approval_stage['id']}/reassignments/{requested.json()['id']}/reject",
        json={"note": "不同意改派"},
        headers=ORIGIN,
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["stage"] == "approval"
    # 已处理的改派不可再次审批。
    review_again = client.post(
        f"{ORDERS}/{approval_stage['id']}/reassignments/{requested.json()['id']}/approve",
        json={"note": "重复审批"},
        headers=ORIGIN,
    )
    assert review_again.status_code == 409
    resumed = client.post(
        f"{ORDERS}/{approval_stage['id']}/disbursement",
        json=disbursement_payload,
        headers=ORIGIN,
    )
    assert resumed.status_code == 200, resumed.text
    assert resumed.json()["stage"] == "disbursed"

    # 已放款订单上注入历史 pending 改派：审批必须 409，且订单保持已放款不回退。
    injected = OrderReassignmentRequest(
        order_id=disbursed["id"],
        from_branch_id=order_env["branch_id"],
        to_branch_id=second_branch,
        to_branch_name="测试第二支行",
        to_officer_id=second_officer,
        to_officer_name="测试信贷员乙",
        reason="历史遗留待审批",
        status="pending",
    )
    db.add(injected)
    db.commit()
    db.refresh(injected)
    stale_review = client.post(
        f"{ORDERS}/{disbursed['id']}/reassignments/{injected.id}/approve",
        json={"note": "同意"},
        headers=ORIGIN,
    )
    assert stale_review.status_code == 409
    db.expire_all()
    declined = client.get(f"{ORDERS}/{disbursed['id']}", headers=ORIGIN)
    assert declined.json()["stage"] == "disbursed"
    assert declined.json()["disbursement_date"] == TODAY.isoformat()


def test_dispatch_only_from_dispatch_stage(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)

    repeat = client.patch(
        f"{ORDERS}/{order['id']}/dispatch",
        json=_dispatch_payload(order_env),
        headers=ORIGIN,
    )
    assert repeat.status_code == 409
    assert repeat.json()["code"] == 40930


@pytest.mark.parametrize(
    ("column", "payload_key"),
    [
        ("appointment_time", "appointment_time"),
        ("appointment_address", "appointment_address"),
        ("sales_id", "sales_id"),
    ],
)
def test_dispatch_requires_appointment_fields(client, order_env, column, payload_key):
    """派单必须补齐时间/地址/销售人，缺一项返回 42230；日期在库中非空。"""
    order = _create_order(client)
    order_env["db"].execute(
        update(MortgageOrder).where(MortgageOrder.id == order["id"]).values({column: None})
    )
    order_env["db"].commit()
    payload = _dispatch_payload(order_env)
    payload.pop(payload_key, None)

    response = client.patch(
        f"{ORDERS}/{order['id']}/dispatch",
        json=payload,
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42230
    assert payload_key in body["fieldErrors"]


def test_dispatch_rejects_short_address(client, order_env):
    """字段清单-配单.md 要求派单签单地址 ≥2 字，后端需同值校验。"""
    order = _create_order(client)
    payload = _dispatch_payload(order_env)
    payload["appointment_address"] = "沪"

    response = client.patch(
        f"{ORDERS}/{order['id']}/dispatch",
        json=payload,
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42201
    assert body["fieldErrors"]["appointment_address"] == "长度不能少于 2 个字符"


def test_dispatch_updates_appointment_and_sales(client, order_env):
    """派单页可补录/修改预约信息与销售人，并同步姓名快照。"""
    order = _create_order(client)
    next_day = TODAY + timedelta(days=1)
    dispatched = _dispatch(
        client,
        order["id"],
        order_env,
        appointment_date=next_day.isoformat(),
        appointment_time="10:15",
        appointment_address="上海市浦东新区新地址 88 号",
        sales_id=2,
    )
    assert dispatched["appointment_date"] == next_day.isoformat()
    assert dispatched["appointment_time"].startswith("10:15")
    assert dispatched["appointment_address"] == "上海市浦东新区新地址 88 号"
    assert dispatched["sales_id"] == 2
    assert dispatched["sales_name"] == "李四"

    fetched = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert fetched.status_code == 200, fetched.text
    body = fetched.json()
    assert body["appointment_date"] == next_day.isoformat()
    assert body["appointment_address"] == "上海市浦东新区新地址 88 号"
    assert body["sales_id"] == 2


def test_dispatch_updates_loan_split(client, order_env):
    """派单页可修改组合贷拆分，总额自动汇总并写入审计（027）。"""
    order = _create_order(
        client,
        loan_method="组合贷",
        loan_amount="2500000.00",
        commercial_loan_amount="1800000.00",
        fund_loan_amount="700000.00",
    )
    dispatched = _dispatch(
        client,
        order["id"],
        order_env,
        commercial_loan_amount="1700000.00",
        fund_loan_amount="800000.00",
    )
    assert dispatched["loan_amount"] == "2500000.00"
    assert dispatched["commercial_loan_amount"] == "1700000.00"
    assert dispatched["fund_loan_amount"] == "800000.00"

    audit = _audit_logs(order_env["db"], "order.dispatch")[-1]
    assert audit.before_json["commercial_loan_amount"] == "1800000.00"
    assert audit.after_json["commercial_loan_amount"] == "1700000.00"
    assert audit.after_json["fund_loan_amount"] == "800000.00"


def test_dispatch_pure_loan_split_and_validation(client, order_env):
    """纯贷派单可修改对应金额；错填另一项被 42234 拦截。"""
    commercial = _create_order(client, loan_method="商贷", loan_amount="2000000.00")
    dispatched = _dispatch(
        client,
        commercial["id"],
        order_env,
        commercial_loan_amount="2100000.00",
    )
    assert dispatched["loan_amount"] == "2100000.00"
    assert dispatched["commercial_loan_amount"] == "2100000.00"
    assert Decimal(dispatched["fund_loan_amount"]) == Decimal("0")

    fund = _create_order(client, loan_method="公积金", loan_amount="2000000.00")
    fund_dispatched = _dispatch(
        client,
        fund["id"],
        order_env,
        fund_loan_amount="2200000.00",
    )
    assert fund_dispatched["loan_amount"] == "2200000.00"
    assert Decimal(fund_dispatched["commercial_loan_amount"]) == Decimal("0")
    assert fund_dispatched["fund_loan_amount"] == "2200000.00"

    invalid = _create_order(client, loan_method="商贷", loan_amount="2000000.00")
    response = client.patch(
        f"{ORDERS}/{invalid['id']}/dispatch",
        json=_dispatch_payload(order_env, fund_loan_amount="100000.00"),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == 42234
    assert "fund_loan_amount" in response.json()["fieldErrors"]


def test_dispatch_combo_split_requires_both_when_edited(client, order_env):
    order = _create_order(
        client,
        loan_method="组合贷",
        loan_amount="2500000.00",
        commercial_loan_amount="1800000.00",
        fund_loan_amount="700000.00",
    )
    response = client.patch(
        f"{ORDERS}/{order['id']}/dispatch",
        json=_dispatch_payload(
            order_env,
            commercial_loan_amount="1700000.00",
            fund_loan_amount=None,
        ),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == 42234
    assert "fund_loan_amount" in response.json()["fieldErrors"]


def test_create_order_requires_loan_method(client, order_env):
    """030：报单必须选择贷款方式，避免未选方式时绕过商贷金额必填。"""
    response = client.post(
        ORDERS,
        json=_order_payload(loan_method=None, loan_amount=None),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == 42234
    assert "loan_method" in response.json()["fieldErrors"]


def test_dispatch_fills_legacy_order_without_loan_method(client, order_env):
    """030：存量「未选贷款方式」订单仍可在派单补选方式与金额（业务规范 14）。

    报单已改为必选方式，存量数据只能直接造库模拟；该路径的旧用例随需求变更被替换，
    这里补回存量数据的回归覆盖。
    """
    order = _create_order(client)
    db = order_env["db"]
    db.execute(
        update(MortgageOrder)
        .where(MortgageOrder.id == order["id"])
        .values(
            loan_method=None,
            loan_amount=None,
            commercial_loan_amount=None,
            fund_loan_amount=None,
        )
    )
    db.commit()

    dispatched = _dispatch(
        client,
        order["id"],
        order_env,
        loan_method="商贷",
        commercial_loan_amount="2000000.00",
    )
    assert dispatched["loan_method"] == "商贷"
    assert dispatched["loan_amount"] == "2000000.00"
    assert dispatched["commercial_loan_amount"] == "2000000.00"
    assert Decimal(dispatched["fund_loan_amount"]) == Decimal("0")

    audit = _audit_logs(order_env["db"], "order.dispatch")[-1]
    assert audit.after_json["loan_method"] == "商贷"


def test_dispatch_changes_loan_method(client, order_env):
    """派单可把纯商贷改为纯公积金，并按原总额补全新方式拆分。"""
    order = _create_order(client, loan_method="商贷", loan_amount="2000000.00")
    dispatched = _dispatch(client, order["id"], order_env, loan_method="公积金")
    assert dispatched["loan_method"] == "公积金"
    assert dispatched["loan_amount"] == "2000000.00"
    assert Decimal(dispatched["commercial_loan_amount"]) == Decimal("0")
    assert dispatched["fund_loan_amount"] == "2000000.00"

    combo = _create_order(client, loan_method="商贷", loan_amount="2000000.00")
    combo_dispatched = _dispatch(
        client,
        combo["id"],
        order_env,
        loan_method="组合贷",
        commercial_loan_amount="1500000.00",
        fund_loan_amount="500000.00",
    )
    assert combo_dispatched["loan_method"] == "组合贷"
    assert combo_dispatched["loan_amount"] == "2000000.00"
    assert combo_dispatched["commercial_loan_amount"] == "1500000.00"
    assert combo_dispatched["fund_loan_amount"] == "500000.00"


def test_dispatch_method_change_without_split_keeps_total(client, order_env):
    """方式变更且未提交拆分时按总额补全，不丢另一侧金额、不误报 422（027 反馈）。"""
    for target, commercial, fund in (
        ("商贷", "2000000.00", "0"),
        ("公积金", "0", "2000000.00"),
    ):
        order = _create_order(
            client,
            loan_method="组合贷",
            loan_amount="2000000.00",
            commercial_loan_amount="1500000.00",
            fund_loan_amount="500000.00",
        )
        dispatched = _dispatch(client, order["id"], order_env, loan_method=target)
        assert dispatched["loan_method"] == target
        assert dispatched["loan_amount"] == "2000000.00"
        assert Decimal(dispatched["commercial_loan_amount"]) == Decimal(commercial)
        assert Decimal(dispatched["fund_loan_amount"]) == Decimal(fund)


def test_dispatch_method_change_with_explicit_pure_amount(client, order_env):
    """前端切换纯贷后提交归集后的总额：总额与商贷金额均应保留 200 万。"""
    order = _create_order(
        client,
        loan_method="组合贷",
        loan_amount="2000000.00",
        commercial_loan_amount="1500000.00",
        fund_loan_amount="500000.00",
    )
    dispatched = _dispatch(
        client,
        order["id"],
        order_env,
        loan_method="商贷",
        commercial_loan_amount="2000000.00",
        fund_loan_amount=None,
    )
    assert dispatched["loan_method"] == "商贷"
    assert dispatched["loan_amount"] == "2000000.00"
    assert dispatched["commercial_loan_amount"] == "2000000.00"
    assert Decimal(dispatched["fund_loan_amount"]) == Decimal("0")


def test_dispatch_combo_blank_split_keeps_existing(client, order_env):
    """派单两项都留空表示沿用现值，不能清空组合贷已有拆分。"""
    order = _create_order(
        client,
        loan_method="组合贷",
        loan_amount="2500000.00",
        commercial_loan_amount="1800000.00",
        fund_loan_amount="700000.00",
    )
    dispatched = _dispatch(
        client,
        order["id"],
        order_env,
        commercial_loan_amount=None,
        fund_loan_amount=None,
    )
    assert dispatched["loan_amount"] == "2500000.00"
    assert dispatched["commercial_loan_amount"] == "1800000.00"
    assert dispatched["fund_loan_amount"] == "700000.00"


def test_sign_confirm_requires_store_but_agent_optional(client, order_env):
    """签单确认必须补全门店；对接经纪人自 028 起选填，缺失不阻塞。"""
    order = _create_order(
        client,
        store_name="待补门店",
        agent_name="待补经纪人",
    )
    # 模拟历史订单：报单后门店/经纪人快照丢失，签单确认只强制补门店。
    db: Session = order_env["db"]
    db.execute(
        update(MortgageOrder)
        .where(MortgageOrder.id == order["id"])
        .values(store_id=None, agent_id=None)
    )
    db.commit()
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42230
    assert "store_id" in body["fieldErrors"]
    assert "agent_id" not in body["fieldErrors"]

    completed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(store_id=order_env["store_id"]),
        headers=ORIGIN,
    )
    assert completed.status_code == 200, completed.text
    assert completed.json()["store_id"] == order_env["store_id"]
    assert completed.json()["agent_id"] is None


def test_sign_confirm_requires_sales(client, order_env):
    """签单确认必须带销售人；派单后历史数据缺销售也要拦住。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    order_env["db"].execute(
        update(MortgageOrder)
        .where(MortgageOrder.id == order["id"])
        .values(sales_id=None, sales_name=None)
    )
    order_env["db"].commit()
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == 42230
    assert "sales_id" in body["fieldErrors"]


@pytest.mark.parametrize("field", ["follow_up_id", "receiver_id"])
def test_sign_confirm_rejects_handover_fields(client, order_env, field):
    """跟单人/接待人由派单确定，签单确认请求不接受这两个字段。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    response = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(**{field: 1}),
        headers=ORIGIN,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == 42201
    assert field in response.json()["fieldErrors"]


def test_intention_bank_options_visible_to_sales(client, order_env):
    """启用银行下拉对报单销售开放，只返回 id/简称且过滤停用银行。"""
    db = order_env["db"]
    branch = db.get(BankBranch, order_env["branch_id"])
    assert branch is not None
    active_bank = db.get(Bank, branch.bank_id)
    assert active_bank is not None
    suffix = uuid4().hex[:6]
    disabled = Bank(name=f"停用银行{suffix}", short_name=f"停{suffix}", status="disabled")
    db.add(disabled)
    db.commit()

    client.cookies.clear()
    assert client.get(BANK_OPTIONS, headers=ORIGIN).status_code == 401

    _login(client, "viewer", "Viewer@12345")
    response = client.get(BANK_OPTIONS, headers=ORIGIN)
    assert response.status_code == 200, response.text
    items = response.json()
    assert {"id": active_bank.id, "short_name": active_bank.short_name} in items
    assert all(item["id"] != disabled.id for item in items)
    assert all(set(item) == {"id", "short_name"} for item in items)

    db.execute(delete(RolePermission).where(RolePermission.role_id == 2))
    db.commit()
    _login(client, "viewer", "Viewer@12345")
    assert client.get(BANK_OPTIONS, headers=ORIGIN).status_code == 403


def test_sales_options_only_include_reporters(client, order_env):
    """销售人候选只含在职且有报单权限的员工。"""
    db = order_env["db"]
    outsider = User(
        id=90,
        name="无报单权限",
        account=f"noreport{uuid4().hex[:4]}",
        phone=f"139{uuid4().int % 10**8:08d}",
        password_hash="x",
        department_id=1,
        status="active",
    )
    db.add(outsider)
    db.commit()

    response = client.get(SALES_OPTIONS, headers=ORIGIN)
    assert response.status_code == 200, response.text
    ids = {item["id"] for item in response.json()}
    assert 1 in ids
    assert 90 not in ids
    assert all(set(item) == {"id", "name"} for item in response.json())

    _login(client, "viewer", "Viewer@12345")
    assert client.get(SALES_OPTIONS, headers=ORIGIN).status_code == 200

    db.execute(delete(RolePermission).where(RolePermission.role_id == 2))
    db.commit()
    assert client.get(SALES_OPTIONS, headers=ORIGIN).status_code == 403


def test_create_order_sales_id_and_bank_snapshot(client, order_env):
    """销售人取所选员工 id；意向银行按 id 解析并写入名称/简称快照。"""
    db = order_env["db"]
    branch = db.get(BankBranch, order_env["branch_id"])
    assert branch is not None
    bank = db.get(Bank, branch.bank_id)
    assert bank is not None
    outsider = User(
        id=91,
        name="无权限员工",
        account=f"nosales{uuid4().hex[:4]}",
        phone=f"137{uuid4().int % 10**8:08d}",
        password_hash="x",
        department_id=1,
        status="active",
    )
    db.add(outsider)
    db.commit()

    _login(client, "viewer", "Viewer@12345")
    created = client.post(
        ORDERS,
        json=_order_payload(
            sales_id=1,
            intention_bank_id=bank.id,
            intention_bank_name="伪造银行名称",
            intention_bank_short="伪造简称",
        ),
        headers=ORIGIN,
    )
    assert created.status_code == 201, created.text
    order = created.json()
    assert order["sales_id"] == 1
    assert order["sales_name"] == "陈知行"
    assert order["intention_bank_id"] == bank.id
    # 销售视图不下发银行全称（D16）；落库快照仍保留正确全称，管理员/跟单视角可读。
    assert order["intention_bank_name"] is None
    assert order["intention_bank_short"] == bank.short_name
    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None and stored.intention_bank_name == bank.name
    _login(client)
    admin_view = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert admin_view.status_code == 200, admin_view.text
    assert admin_view.json()["intention_bank_name"] == bank.name

    no_permission = client.post(ORDERS, json=_order_payload(sales_id=outsider.id), headers=ORIGIN)
    assert no_permission.status_code == 422
    assert no_permission.json()["code"] == 42231

    outsider.status = "disabled"
    db.commit()
    inactive = client.post(ORDERS, json=_order_payload(sales_id=outsider.id), headers=ORIGIN)
    assert inactive.status_code == 422
    assert inactive.json()["code"] == 42230

    missing_bank = client.post(
        ORDERS,
        json=_order_payload(sales_id=1, intention_bank_id=99999999),
        headers=ORIGIN,
    )
    assert missing_bank.status_code == 404
    assert missing_bank.json()["code"] == 40423


def test_create_order_accepts_supervision(client, order_env):
    """报单可选监管情况；纯监管/带押过户必须带机构，不监管不得带机构。"""
    order = _create_order(client, supervision="纯监管", supervision_agency="置业担保")
    assert order["supervision"] == "纯监管"
    assert order["supervision_agency"] == "置业担保"

    missing_agency = client.post(
        ORDERS,
        json=_order_payload(supervision="带押过户"),
        headers=ORIGIN,
    )
    assert missing_agency.status_code == 422

    extra_agency = client.post(
        ORDERS,
        json=_order_payload(supervision="不监管", supervision_agency="同策"),
        headers=ORIGIN,
    )
    assert extra_agency.status_code == 422


def test_supervision_requires_agency_matrix(client, order_env):
    first = _create_order(client)
    transfer = _dispatch(
        client,
        first["id"],
        order_env,
        supervision="带押过户",
        supervision_agency="置业担保",
    )
    assert transfer["supervision"] == "带押过户"
    assert transfer["supervision_agency"] == "置业担保"

    second = _create_order(client)
    pure = _dispatch(
        client, second["id"], order_env, supervision="纯监管", supervision_agency="同策"
    )
    assert pure["supervision"] == "纯监管"
    assert pure["supervision_agency"] == "同策"

    third = _create_order(client)
    forbidden = client.patch(
        f"{ORDERS}/{third['id']}/dispatch",
        json=_dispatch_payload(order_env, supervision="不监管", supervision_agency="同策"),
        headers=ORIGIN,
    )
    assert forbidden.status_code == 422
    assert "仅纯监管" not in forbidden.json()["message"]

    fourth = _create_order(client)
    missing_agency = client.patch(
        f"{ORDERS}/{fourth['id']}/dispatch",
        json=_dispatch_payload(order_env, supervision="带押过户"),
        headers=ORIGIN,
    )
    assert missing_agency.status_code == 422

    # 签单确认同样要求监管机构与监管情况匹配。
    fifth = _create_order(client)
    _dispatch(
        client,
        fifth["id"],
        order_env,
        supervision="带押过户",
        supervision_agency="置业担保",
    )
    signed = client.post(
        f"{ORDERS}/{fifth['id']}/sign-confirm",
        json=_sign_payload(supervision="带押过户", supervision_agency="置业担保"),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    invalid_sign = client.post(
        f"{ORDERS}/{fifth['id']}/sign-confirm",
        json=_sign_payload(supervision="不监管", supervision_agency="同策"),
        headers=ORIGIN,
    )
    assert invalid_sign.status_code == 422
    assert "仅纯监管" not in invalid_sign.json()["message"]


def test_sales_view_includes_cost(client, order_env):
    store, agent = _store_with_agent(order_env["db"], 2, "销售视图门店", "销售视图经纪人")
    _login(client, "viewer", "Viewer@12345")
    own = _create_order(client, store_id=store.id, agent_id=agent.id)
    _login(client)
    _dispatch(client, own["id"], order_env)
    signed = client.post(f"{ORDERS}/{own['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN)
    assert signed.status_code == 200, signed.text

    _login(client, "viewer", "Viewer@12345")
    listing = client.get(f"{ORDERS}?scope=sales", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    item = listing.json()["items"][0]
    assert Decimal(item["cost_amount"]) == Decimal("5000.00")
    assert item["cost_note"] == "测试成本"
    assert item["bank_full_name"] is None
    assert item["officer_phone"] == "13800009999"


def test_order_stats_and_business_confirm_filter(client, order_env):
    _create_order(client)  # A：dispatch

    signed = _create_order(client)  # B：sign
    _dispatch(client, signed["id"], order_env)

    _approved_order(client, order_env)  # C：approval，待确认
    _disbursed_order(client, order_env, confirm=False)  # D：disbursed，待确认
    completed_source = _disbursed_order(client, order_env)  # E：disbursed→done
    completed = client.post(f"{ORDERS}/{completed_source['id']}/complete", headers=ORIGIN)
    assert completed.status_code == 200, completed.text

    cancelled = _create_order(client)  # F：cancelled
    cancel_response = client.post(
        f"{ORDERS}/{cancelled['id']}/cancel",
        json={"reason": "统计用取消"},
        headers=ORIGIN,
    )
    assert cancel_response.status_code == 200, cancel_response.text

    stats = client.get(f"{ORDERS}/stats", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["total"] == 6
    assert body["dispatch"] == 1
    assert body["sign"] == 1
    assert body["approval"] == 1
    assert body["disbursed"] == 1
    assert body["done"] == 1
    assert body["cancelled"] == 1
    assert body["pending_confirm"] == 2
    assert body["pending_confirm_only"] == 2
    assert body["rejected_confirm"] == 0
    assert Decimal(body["total_approved"]) == Decimal("6000000.00")
    assert Decimal(body["signed_amount_30d"]) == Decimal("6000000.00")
    assert body["signed_count_30d"] == 3
    assert body["banks"] == [{"id": order_env["branch_id"], "name": "测试支行"}]
    assert body["owners"] == [{"id": 1, "name": "陈知行"}]
    assert body["earliest_dispatch_at"] == f"{TODAY:%Y-%m-%d} 14:30"

    filtered = client.get(f"{ORDERS}/stats?stage=dispatch", headers=ORIGIN)
    assert filtered.status_code == 200, filtered.text
    assert filtered.json()["total"] == 1

    needs_confirm = client.get(f"{ORDERS}?needs_confirm=true", headers=ORIGIN)
    assert needs_confirm.status_code == 200, needs_confirm.text
    assert needs_confirm.json()["total"] == 2

    confirmed_list = client.get(f"{ORDERS}?business_confirm=confirmed", headers=ORIGIN)
    assert confirmed_list.status_code == 200, confirmed_list.text
    assert confirmed_list.json()["total"] == 1


def test_pending_confirm_requires_approval(client, order_env):
    """未审批的订单不进入“待业务确认”；审批驳回的订单要进入待业务确认（033 B1）。"""
    signed = _signed_order(client, order_env)
    assert signed["stage"] == "approval"
    assert signed["approval_result"] == "pending"

    stats = client.get(f"{ORDERS}/stats", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["pending_confirm"] == 0
    assert body["pending_confirm_only"] == 0
    assert body["rejected_confirm"] == 0
    assert body["signed_count_30d"] == 1
    assert Decimal(body["signed_amount_30d"]) == Decimal("2000000.00")

    needs_confirm = client.get(f"{ORDERS}?needs_confirm=true", headers=ORIGIN)
    assert needs_confirm.status_code == 200, needs_confirm.text
    assert needs_confirm.json()["total"] == 0

    rejected = client.post(
        f"{ORDERS}/{signed['id']}/approval",
        json=_approval_payload(approval_result="rejected", approval_amount="0"),
        headers=ORIGIN,
    )
    assert rejected.status_code == 200, rejected.text

    # 审批驳回同样需要销售业务确认，统计与列表同源计入。
    stats = client.get(f"{ORDERS}/stats", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    assert stats.json()["pending_confirm"] == 1
    assert stats.json()["pending_confirm_only"] == 1
    assert stats.json()["rejected_confirm"] == 0

    needs_confirm = client.get(f"{ORDERS}?needs_confirm=true", headers=ORIGIN)
    assert needs_confirm.status_code == 200, needs_confirm.text
    assert needs_confirm.json()["total"] == 1
    assert needs_confirm.json()["items"][0]["id"] == signed["id"]


def test_order_stats_signed_amount_uses_commercial(client, order_env):
    """030：近 30 天签单金额只累计商贷，组合贷公积金不计入。"""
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
        ),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    assert signed.json()["stage"] == "approval"

    stats = client.get(f"{ORDERS}/stats", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["signed_count_30d"] == 1
    assert Decimal(body["signed_amount_30d"]) == Decimal("1800000.00")


def test_sign_date_allows_past_but_not_future(client, order_env):
    past = (TODAY - timedelta(days=30)).isoformat()
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)

    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(sign_date=past),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    assert signed.json()["sign_date"] == past

    future_order = _create_order(client)
    _dispatch(client, future_order["id"], order_env)
    future = client.post(
        f"{ORDERS}/{future_order['id']}/sign-confirm",
        json=_sign_payload(sign_date=(TODAY + timedelta(days=1)).isoformat()),
        headers=ORIGIN,
    )
    assert future.status_code == 422
    assert future.json()["code"] == 42231


def test_sign_loan_amount_validation(client, order_env):
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)

    zero_loan = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(loan_amount="0"),
        headers=ORIGIN,
    )
    assert zero_loan.status_code == 422

    over_contract = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(loan_amount="4000000.00"),
        headers=ORIGIN,
    )
    assert over_contract.status_code == 422
    assert over_contract.json()["code"] == 42232

    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert signed.status_code == 200, signed.text

    early_approval = client.post(
        f"{ORDERS}/{order['id']}/approval",
        json=_approval_payload(approval_date=(TODAY - timedelta(days=1)).isoformat()),
        headers=ORIGIN,
    )
    assert early_approval.status_code == 422
    assert early_approval.json()["code"] == 42240


def test_attachment_delete_stage_guard_and_upload_audit(client, order_env, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "order_attachment_dir", str(tmp_path / "attachments"))
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 4

    def _upload(order_id: int, stage: str = "dispatch", category: str = "other") -> dict:
        response = client.post(
            f"{ORDERS}/{order_id}/attachments",
            files={"file": ("阶段凭证.png", png, "image/png")},
            data={"stage": stage, "category": category},
            headers=ORIGIN,
        )
        assert response.status_code == 201, response.text
        return response.json()

    # 签单阶段允许上传/删除；上传审计拿到真实附件 id（flush 修复）。
    sign_order = _create_order(client)
    _dispatch(client, sign_order["id"], order_env)
    sign_attachment = _upload(sign_order["id"], "sign", "contract")
    logs = _audit_logs(order_env["db"], "order.attachment.upload")
    assert logs
    assert logs[-1].after_json["attachment_id"] == sign_attachment["id"]
    assert logs[-1].after_json["attachment_stage"] == "sign"
    assert client.delete(sign_attachment["download_url"], headers=ORIGIN).status_code == 204

    # 已取消订单：上传与删除都 409。
    cancelled = _create_order(client)
    cancelled_attachment = _upload(cancelled["id"], "dispatch", "id_card")
    cancel_response = client.post(
        f"{ORDERS}/{cancelled['id']}/cancel",
        json={"reason": "附件阶段取消"},
        headers=ORIGIN,
    )
    assert cancel_response.status_code == 200, cancel_response.text
    assert client.delete(cancelled_attachment["download_url"], headers=ORIGIN).status_code == 409
    blocked_upload = client.post(
        f"{ORDERS}/{cancelled['id']}/attachments",
        files={"file": ("取消后.png", png, "image/png")},
        data={"stage": "dispatch", "category": "other"},
        headers=ORIGIN,
    )
    assert blocked_upload.status_code == 409

    # 已放款订单：026 起允许删除附件（放款后仍可补/换过户资料）。
    disbursed = _disbursed_order(client, order_env)
    disbursed_attachment = _upload(disbursed["id"], "disbursed", "receipt")
    assert client.delete(disbursed_attachment["download_url"], headers=ORIGIN).status_code == 204

    # 已完结订单：删除附件 409。
    done_order = _disbursed_order(client, order_env)
    done_attachment = _upload(done_order["id"], "disbursed", "new_property")
    completed = client.post(f"{ORDERS}/{done_order['id']}/complete", headers=ORIGIN)
    assert completed.status_code == 200, completed.text
    assert client.delete(done_attachment["download_url"], headers=ORIGIN).status_code == 409
    done_upload = client.post(
        f"{ORDERS}/{done_order['id']}/attachments",
        files={"file": ("完结后补传.png", png, "image/png")},
        data={"stage": "disbursed", "category": "other"},
        headers=ORIGIN,
    )
    assert done_upload.status_code == 409


def test_create_order_allows_missing_customer_info(client, order_env):
    """客户信息选填：全空可创建；签单确认时补录主贷人姓名。"""
    order = _create_order(
        client,
        customer_name=None,
        customer_phone=None,
        customer_id_card=None,
        marriage=None,
        work_type=None,
    )
    for field in ("customer_name", "customer_phone", "customer_id_card", "marriage", "work_type"):
        assert order[field] is None

    _dispatch(client, order["id"], order_env)
    signed = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(customer_name="补录客户"),
        headers=ORIGIN,
    )
    assert signed.status_code == 200, signed.text
    assert signed.json()["customer_name"] == "补录客户"


def test_create_order_normalizes_blank_customer_fields(client, order_env):
    """空白字符串按未填写处理，避免空字符串写入订单。"""
    order = _create_order(
        client,
        customer_name=" ",
        customer_phone=" ",
        customer_id_card=" ",
        marriage=None,
        work_type=None,
    )
    for field in ("customer_name", "customer_phone", "customer_id_card", "marriage", "work_type"):
        assert order[field] is None


def test_create_order_still_validates_provided_customer_fields(client, order_env):
    """选填不等于跳过格式校验：已填写的手机号/证件号仍须合法。"""
    bad_phone = client.post(ORDERS, json=_order_payload(customer_phone="12345"), headers=ORIGIN)
    assert bad_phone.status_code == 422

    bad_id_card = client.post(ORDERS, json=_order_payload(customer_id_card="123"), headers=ORIGIN)
    assert bad_id_card.status_code == 422


def test_policy_snapshot_includes_company_rates_and_tier() -> None:
    """快照写入双端返点、阶段/特别政策与命中档位公司端（JSONB，不动表结构）。"""
    tier = PolicyRateTier(
        id=1,
        min_amount=Decimal("1000000"),
        pub_rate=Decimal("6"),
        pri_rate=None,
        company_pub_rate=Decimal("6.5"),
        company_pri_rate=Decimal("6.4"),
        company_sub_rate=None,
    )
    summary = PolicySummary(
        id=2,
        version_no=3,
        pub_rate=Decimal("6.3"),
        pri_rate=None,
        company_pub_rate=Decimal("6.5"),
        company_pri_rate=None,
        company_sub_rate=Decimal("0.8"),
        rate_tiers=[tier],
        stage_mode="amount",
        stage_value=Decimal("300"),
        stage_note="对公开卡",
        special_mode="ratio",
        special_value=Decimal("0.7"),
        special_note="元旦后放款",
        effective_from=date(2026, 12, 1),
        effective_to=None,
        is_current=True,
        status="effective",
    )
    snapshot = policy_snapshot_of(
        PolicyResolveResponse(
            sign_date=date(2026, 12, 1),
            matched=summary,
            matched_tier=tier,
            reason="matched",
            message="",
            version_count=1,
            next_effective_from=None,
        )
    )
    assert snapshot["company_pub_rate"] == "6.5"
    assert snapshot["company_pri_rate"] is None
    assert snapshot["company_sub_rate"] == "0.8"
    assert (snapshot["stage_mode"], snapshot["stage_value"]) == ("amount", "300")
    assert (snapshot["special_mode"], snapshot["special_value"]) == ("ratio", "0.7")
    assert snapshot["matched_tier"] == {
        "min_amount": "1000000",
        "pub_rate": "6",
        "pri_rate": None,
        "company_pub_rate": "6.5",
        "company_pri_rate": "6.4",
        "company_sub_rate": None,
    }


def test_dispatch_does_not_write_sales_policy(client, order_env):
    """销售政策改为签单确认填写，派单仅做机构/信贷员/内部交接。"""
    order = _create_order(client)
    body = _dispatch(client, order["id"], order_env)
    assert body["stage"] == "sign"
    assert body["sales_policy_side"] is None
    assert body["sales_policy_amount"] is None
    assert body["sales_policy"] is None

    logs = _audit_logs(order_env["db"], "order.dispatch")
    assert logs[-1].after_json["sales_policy_side"] is None
    assert logs[-1].after_json["sales_policy_amount"] is None
