"""按揭订单域接口测试：状态机、编号、财务联动、权限裁剪、附件与改派。

测试数据全部为虚构客户与机构，禁止真实 PII。
"""

from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import (
    Bank,
    BankBranch,
    BankPolicyVersion,
    FinanceOrder,
    LoanOfficer,
    OrderNumberSequence,
    RolePermission,
    User,
)

ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"
ORDERS = "/api/v1/orders"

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
    policy = BankPolicyVersion(
        branch_id=branch.id,
        version_no=1,
        pub_rate=Decimal("6.800"),
        pri_rate=Decimal("6.500"),
        sub_rate=Decimal("6.200"),
        effective_from=TODAY - timedelta(days=30),
        is_current=True,
    )
    db.add_all([officer, policy])
    db.commit()
    client.headers["origin"] = settings.app_origin
    _login(client)
    yield {"db": db, "branch_id": branch.id, "officer_id": officer.id}


def _order_payload(**overrides) -> dict:
    data = {
        "appointment_date": TODAY.isoformat(),
        "appointment_time": "14:30",
        "customer_name": "测试客户甲",
        "customer_phone": "13800001111",
        "customer_id_card": "310101199001011234",
        "marriage": "已婚",
        "work_type": "上班族",
        "store_name": "测试门店",
        "agent_name": "测试经纪人",
        "contact_name": "测试联系人",
        "contact_phone": "13800002222",
        "contract_amount": "3000000.00",
        "loan_method": "商贷",
        "loan_amount": "2000000.00",
        "loan_count": "首套",
        "multi_child": False,
        "special_note": "演示假数据",
    }
    data.update(overrides)
    return data


def _dispatch_payload(env: dict, **overrides) -> dict:
    data = {
        "bank_branch_id": env["branch_id"],
        "officer_id": env["officer_id"],
        "follow_up_id": 1,
        "sales_policy": "测试给销售政策",
        "supervision": "不监管",
    }
    data.update(overrides)
    return data


def _sign_payload(**overrides) -> dict:
    data = {
        "sign_date": TODAY.isoformat(),
        "sign_time": "10:30",
        "sign_address": "测试路 1 号测试大厦",
        "loan_method": "商贷",
        "loan_amount": "2000000.00",
        "loan_count": "首套",
        "customer_name": "测试客户甲",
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
        json={"disbursement_date": TODAY.isoformat(), "disbursement_amount": "2000000.00"},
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


def test_sales_scope_masks_and_cannot_dispatch(client, order_env):
    _login(client, "viewer", "Viewer@12345")
    own = _create_order(client)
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
    assert item["officer_phone"] is None
    assert item["cost_amount"] is None
    assert item["cost_note"] is None

    detail = client.get(f"{ORDERS}/{own['id']}", headers=ORIGIN)
    assert detail.status_code == 200
    assert detail.json()["bank_full_name"] is None
    assert detail.json()["officer_phone"] is None


def test_attachment_upload_download_delete(client, order_env, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "order_attachment_dir", str(tmp_path / "attachments"))
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    url = f"{ORDERS}/{order['id']}/attachments"
    png = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 4

    uploaded = client.post(
        url,
        files={"file": ("测试凭证.png", png, "image/png")},
        data={"category": "property"},
        headers=ORIGIN,
    )
    assert uploaded.status_code == 201, uploaded.text
    attachment = uploaded.json()
    assert attachment["original_name"] == "测试凭证.png"
    assert attachment["content_type"] == "image/png"
    assert attachment["size_bytes"] == len(png)
    assert attachment["download_url"].endswith(f"/{attachment['id']}")

    download = client.get(attachment["download_url"], headers=ORIGIN)
    assert download.status_code == 200
    assert download.content == png
    assert download.headers["content-type"] == "image/png"

    bad_ext = client.post(
        url,
        files={"file": ("说明.txt", b"hello", "text/plain")},
        data={"category": "other"},
        headers=ORIGIN,
    )
    assert bad_ext.status_code == 422

    spoofed = client.post(
        url,
        files={"file": ("伪造.png", b"not-a-png", "image/png")},
        data={"category": "other"},
        headers=ORIGIN,
    )
    assert spoofed.status_code == 422

    monkeypatch.setattr(settings, "order_attachment_max_bytes", 8)
    oversized = client.post(
        url,
        files={"file": ("大图.png", png, "image/png")},
        data={"category": "other"},
        headers=ORIGIN,
    )
    assert oversized.status_code == 422
    monkeypatch.setattr(settings, "order_attachment_max_bytes", 10 * 1024 * 1024)

    removed = client.delete(attachment["download_url"], headers=ORIGIN)
    assert removed.status_code == 204
    assert client.get(attachment["download_url"], headers=ORIGIN).status_code == 404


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
        json={"disbursement_date": TODAY.isoformat(), "disbursement_amount": "100.00"},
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
            "disbursement_amount": "2000000.00",
        },
        headers=ORIGIN,
    )
    assert future.status_code == 422
    assert future.json()["code"] == 42231
