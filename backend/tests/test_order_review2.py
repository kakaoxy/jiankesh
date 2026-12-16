"""046/044 order 后端审查补充回归：越界 ID、写响应脱敏、重签冲突与审计快照。"""

from __future__ import annotations

from decimal import Decimal

import pytest
from sqlalchemy import update
from sqlalchemy.orm import Session
from test_orders import (  # noqa: F401
    ORDERS,
    ORIGIN,
    _approval_payload,
    _approved_order,
    _create_order,
    _dispatch_payload,
    _login,
    _order_payload,
    _sign_payload,
    _signed_order,
    _store_with_agent,
    order_env,
)
from test_sales_allocation import (
    _login_finance,
    _set_allocation,
)
from test_sales_allocation import (
    allocation_env as _allocation_env_fixture,
)

from app.models import (
    AuditLog,
    BankBranch,
    LoanOfficer,
    MortgageOrder,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.services.orders.queries import active_sales_option

# 导入即注册 order_env / allocation_env fixture；显式引用一次，避免仅因 lint 删除导入。
_ORDER_ENV_FIXTURE = order_env
_ALLOCATION_ENV_FIXTURE = _allocation_env_fixture
VIEWER_PASSWORD = "Viewer@12345"
HUGE_ID = 2_147_483_648


@pytest.fixture
def review_env(request: pytest.FixtureRequest) -> dict:
    """复用 allocation_env（财务 + 候选人 + 无关/无权限员工）测试环境。"""
    return request.getfixturevalue("_allocation_env_fixture")


def _audit_logs(db: Session, action_code: str) -> list[AuditLog]:
    db.expire_all()
    return list(
        db.query(AuditLog).filter(AuditLog.action_code == action_code).order_by(AuditLog.id).all()
    )


def test_out_of_range_order_path_and_filter_ids_do_not_500(client, review_env, db: Session) -> None:
    """越界 int4 的订单路径/筛选/附件 id 统一按 404 或空结果处理，不触发数据库 500。"""
    order = _signed_order(client, review_env)
    _login_finance(client)

    for key in (str(HUGE_ID), "9" * 5000, str(10**20)):
        detail = client.get(f"{ORDERS}/{key}", headers=ORIGIN)
        assert detail.status_code == 404, f"{key[:20]}: {detail.text}"
        assert detail.json()["code"] == 40420

    clear_payload = {"secondary_sales_id": None, "contribution_percent": None}
    out_of_range_put = client.put(
        f"{ORDERS}/{HUGE_ID}/sales-allocation", json=clear_payload, headers=ORIGIN
    )
    assert out_of_range_put.status_code == 404
    assert out_of_range_put.json()["code"] == 40420
    # 既有的「不存在订单」语义保持 404。
    missing = client.get(f"{ORDERS}/999999", headers=ORIGIN)
    assert missing.status_code == 404
    assert missing.json()["code"] == 40420

    for bad_candidate in (HUGE_ID, 10**20):
        response = _set_allocation(client, order["id"], bad_candidate, "30.00")
        assert response.status_code == 422, response.text
        body = response.json()
        assert body["code"] != 0
        assert "secondary_sales_id" in body["fieldErrors"]
    # 服务层直调同样按不合格候选处理，不把越界值绑定到整型列。
    assert active_sales_option(db, HUGE_ID) is None
    assert active_sales_option(db, 10**20) is None

    stats = client.get(ORDERS + "/stats", params={"bank_branch_id": HUGE_ID}, headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    assert stats.json()["total"] == 0
    listing = client.get(ORDERS, params={"follow_up_id": HUGE_ID}, headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    assert listing.json()["total"] == 0
    listing_bank = client.get(ORDERS, params={"bank_branch_id": 10**20}, headers=ORIGIN)
    assert listing_bank.status_code == 200, listing_bank.text
    assert listing_bank.json()["total"] == 0
    for page in (10**20, 10**30):
        huge_page = client.get(ORDERS, params={"page": page}, headers=ORIGIN)
        assert huge_page.status_code == 200, huge_page.text
        assert huge_page.json()["items"] == []
        assert huge_page.json()["total"] == 1
        assert huge_page.json()["page"] == page

    attachment = client.get(f"{ORDERS}/{order['id']}/attachments/{HUGE_ID}", headers=ORIGIN)
    assert attachment.status_code == 404
    assert attachment.json()["code"] == 40421

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.secondary_sales_id is None
    assert stored.secondary_sales_contribution_percent is None
    assert _audit_logs(db, "order.sales_allocation.update") == []


def test_out_of_range_payload_ids_return_business_errors_not_500(client, review_env) -> None:
    """报单/派单/改派 payload 的越界人员与机构 id 返回 422/404，不落入 int4 溢出。"""
    _login(client)

    create_sales = client.post(ORDERS, json=_order_payload(sales_id=HUGE_ID), headers=ORIGIN)
    assert create_sales.status_code == 422, create_sales.text
    assert "sales_id" in create_sales.json()["fieldErrors"]

    create_bank = client.post(
        ORDERS, json=_order_payload(intention_bank_id=HUGE_ID), headers=ORIGIN
    )
    assert create_bank.status_code == 404, create_bank.text
    assert create_bank.json()["code"] == 40423

    unsigned = _create_order(client)
    dispatch = client.patch(
        f"{ORDERS}/{unsigned['id']}/dispatch",
        json=_dispatch_payload(review_env, sales_id=HUGE_ID),
        headers=ORIGIN,
    )
    assert dispatch.status_code == 422, dispatch.text
    assert "sales_id" in dispatch.json()["fieldErrors"]

    approved = _approved_order(client, review_env)
    bad_reassign = client.post(
        f"{ORDERS}/{approved['id']}/reassignments",
        json={
            "to_branch_id": HUGE_ID,
            "to_officer_id": review_env["officer_id"],
            "reason": "越界机构",
        },
        headers=ORIGIN,
    )
    assert bad_reassign.status_code == 404, bad_reassign.text
    assert bad_reassign.json()["code"] == 40423
    bad_review = client.post(
        f"{ORDERS}/{approved['id']}/reassignments/{HUGE_ID}/approve",
        json={"note": "越界申请"},
        headers=ORIGIN,
    )
    assert bad_review.status_code == 404, bad_review.text
    assert bad_review.json()["code"] == 40422


def test_approval_out_of_range_bank_branch_id_is_422_for_both_results(
    client, review_env, db: Session
) -> None:
    """审批登记直接写 int4 列：approval_bank_branch_id 越界在通过/驳回下都返回 422。"""
    order = _signed_order(client, review_env)
    _login(client)
    for result in ("approved", "rejected"):
        response = client.post(
            f"{ORDERS}/{order['id']}/approval",
            json=_approval_payload(approval_result=result, approval_bank_branch_id=HUGE_ID),
            headers=ORIGIN,
        )
        assert response.status_code == 422, response.text
        body = response.json()
        assert body["code"] != 0
        assert "approval_bank_branch_id" in body["fieldErrors"]

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.stage == "approval"
    assert stored.approval_result == "pending"
    assert stored.approval_date is None
    assert stored.approval_bank_branch_id is None


def test_allocation_put_masks_response_for_role_without_full_order_read(
    client, review_env, db: Session
) -> None:
    """仅持 allocation.update 的自定义角色可写但响应按销售视图脱敏；财务/管理员仍全量。"""
    order = _signed_order(client, review_env)
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.add(Role(id=30, code="allocation_only", name="仅分配", data_scope="self", is_builtin=False))
    db.add(RolePermission(role_id=30, permission_key="order.sales_allocation.update"))
    # 模拟迁移/种子给管理员内置角色回填的新权限。
    db.add(RolePermission(role_id=1, permission_key="order.sales_allocation.update"))
    db.commit()
    db.add(UserRole(user_id=53, role_id=30))
    db.commit()

    _login(client, "no_report_user", VIEWER_PASSWORD)
    # 该角色不能读取订单详情，但 046 允许其维护分配。
    assert client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN).status_code == 403
    saved = _set_allocation(client, order["id"], 2, "30.00")
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["customer_name"] == "测**"
    assert body["customer_phone"] == "138****1111"
    assert body["customer_id_card"] == "310101********1234"
    assert body["bank_full_name"] is None
    assert body["follow_up_phone"] is None
    assert [item["contribution_percent"] for item in body["sales_allocations"]] == [
        "70.00",
        "30.00",
    ]

    # 幂等早返分支使用同一脱敏口径。
    repeated = _set_allocation(client, order["id"], 2, "30.00")
    assert repeated.status_code == 200, repeated.text
    assert repeated.json()["customer_name"] == "测**"
    assert repeated.json()["customer_phone"] == "138****1111"
    assert repeated.json()["customer_id_card"] == "310101********1234"
    assert repeated.json()["bank_full_name"] is None
    assert len(_audit_logs(db, "order.sales_allocation.update")) == 1

    # 财务全量视图保持明文（脱敏回归不能误伤正常维护流程）。
    _login_finance(client)
    finance_saved = _set_allocation(client, order["id"], 2, "25.00")
    assert finance_saved.status_code == 200, finance_saved.text
    finance_body = finance_saved.json()
    assert finance_body["customer_name"] == "测试客户甲"
    assert finance_body["customer_phone"] == "13800001111"
    assert finance_body["customer_id_card"] == "310101199001011234"
    assert finance_body["bank_full_name"] is not None
    assert finance_body["bank_full_name"].endswith("测试支行")

    # 管理员（与迁移后生产口径一致持有新权限）同样返回全量视图。
    _login(client)
    admin_saved = _set_allocation(client, order["id"], 2, "20.00")
    assert admin_saved.status_code == 200, admin_saved.text
    assert admin_saved.json()["customer_name"] == "测试客户甲"
    assert admin_saved.json()["customer_phone"] == "13800001111"


def test_resign_primary_cannot_be_current_secondary(client, review_env, db: Session) -> None:
    """重签把报单人改为当前第二销售人：422 字段错误、不写入、不误报 409 编号冲突。"""
    order = _signed_order(client, review_env)
    _login_finance(client)
    assert _set_allocation(client, order["id"], 2, "30.00").status_code == 200

    _login(client)
    approved = client.post(
        f"{ORDERS}/{order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    db.expire_all()
    second_branch = BankBranch(
        bank_id=db.get(BankBranch, review_env["branch_id"]).bank_id,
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
    requested = client.post(
        f"{ORDERS}/{order['id']}/reassignments",
        json={
            "to_branch_id": second_branch.id,
            "to_officer_id": second_officer.id,
            "reason": "审查测试改派",
        },
        headers=ORIGIN,
    )
    assert requested.status_code == 201, requested.text
    reassigned = client.post(
        f"{ORDERS}/{order['id']}/reassignments/{requested.json()['id']}/approve",
        json={"note": "同意"},
        headers=ORIGIN,
    )
    assert reassigned.status_code == 200, reassigned.text
    assert reassigned.json()["stage"] == "sign"
    assert reassigned.json()["order_no"] == order["order_no"]

    store2, agent2 = _store_with_agent(db, 2, "第二销售人门店", "第二销售人经纪人")
    payload = _sign_payload(
        sales_id=2,
        store_id=store2.id,
        agent_id=agent2.id,
        bank_branch_id=review_env["branch_id"],
        officer_id=review_env["officer_id"],
    )
    rejected = client.post(f"{ORDERS}/{order['id']}/sign-confirm", json=payload, headers=ORIGIN)
    assert rejected.status_code == 422, rejected.text
    rejected_body = rejected.json()
    assert rejected_body["code"] == 42234
    assert "第二销售人" in rejected_body["fieldErrors"]["sales_id"]

    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    assert stored.stage == "sign"
    assert stored.order_no == order["order_no"]
    assert stored.secondary_sales_id == 2
    assert str(stored.secondary_sales_contribution_percent) == "30.00"
    assert stored.policy_snapshot is None
    assert stored.sales_policy_amount == Decimal("13000.00")
    assert len(_audit_logs(db, "order.sign_confirm")) == 1

    # 保持报单人不变的重签仍可完成，且原分配保留。
    valid_payload = _sign_payload(
        bank_branch_id=review_env["branch_id"],
        officer_id=review_env["officer_id"],
    )
    resigned = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm", json=valid_payload, headers=ORIGIN
    )
    assert resigned.status_code == 200, resigned.text
    assert resigned.json()["sales_id"] == 1
    assert resigned.json()["stage"] == "approval"
    assert [row["role"] for row in resigned.json()["sales_allocations"]] == ["primary", "secondary"]


def test_resign_audit_before_keeps_legacy_subsidy_and_old_policy(
    client, review_env, db: Session
) -> None:
    """重签清空历史补贴前，审计 before 必须保留旧补贴/旧销售政策金额，after 才是新值。"""
    order = _signed_order(client, review_env)
    db.expire_all()
    stored = db.get(MortgageOrder, order["id"])
    assert stored is not None
    stored.sales_pub_subsidy = True
    stored.sales_pub_subsidy_rate = Decimal("1.0")
    stored.sales_policy_side = "pub"
    stored.sales_policy_amount = Decimal("15600.00")
    stored.stage = "sign"
    stored.policy_snapshot = None
    db.commit()

    _login(client)
    resigned = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(sales_policy_side="pub"),
        headers=ORIGIN,
    )
    assert resigned.status_code == 200, resigned.text
    body = resigned.json()
    assert body["sales_pub_subsidy"] is False
    assert body["sales_pub_subsidy_rate"] is None
    assert body["sales_policy_amount"] == "13600.00"

    logs = _audit_logs(db, "order.sign_confirm")
    assert len(logs) == 2
    before, after = logs[-1].before_json, logs[-1].after_json
    assert before["sales_pub_subsidy"] is True
    assert before["sales_pub_subsidy_rate"] == "1.000"
    assert before["sales_policy_amount"] == "15600.00"
    assert before["sales_policy_side"] == "pub"
    assert {"store_id", "agent_id", "sales_id"} <= set(before)
    assert after["sales_pub_subsidy"] is False
    assert after["sales_pub_subsidy_rate"] is None
    assert after["sales_policy_amount"] == "13600.00"
    assert after["stage"] == "approval"
