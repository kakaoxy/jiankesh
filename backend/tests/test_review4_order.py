"""2026-12-17 迭代后审查回归（订单域）：写范围、全量读权限、脱敏、改密门、NUL、字段错误、接待人。

测试数据全部为既有测试夹具的假数据。
"""

from __future__ import annotations

from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_orders import (
    ORDERS,
    ORIGIN,
    TODAY,
    _approval_payload,
    _create_order,
    _dispatch,
    _dispatch_payload,
    _grant,
    _login,
    _order_payload,
    _sign_payload,
    _signed_order,
    _store_with_agent,
    order_env,
)

from app.core.errors import AppError
from app.core.security import hash_password
from app.models import (
    Bank,
    BankBranch,
    BankPolicyRateTier,
    BankPolicyVersion,
    MortgageOrder,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.services.orders.common import resolve_policy_snapshot
from app.services.orders.sales_policy import resolve_sales_policy

_ORDER_ENV_FIXTURE = order_env
VIEWER_PASSWORD = "Viewer@12345"
REVIEW_PASSWORD = "AuditScopePass123!"


def _add_role_user(
    db: Session,
    *,
    role_id: int,
    code: str,
    permissions: tuple[str, ...],
    data_scope: str = "self",
    user_id: int,
    account: str,
    must_change: bool = False,
) -> None:
    db.add(Role(id=role_id, code=code, name=f"审查四号角色{role_id}", data_scope=data_scope))
    db.flush()
    db.add_all(
        RolePermission(role_id=role_id, permission_key=key) for key in sorted(set(permissions))
    )
    db.add(
        User(
            id=user_id,
            name=f"审查四号用户{user_id}",
            account=account,
            phone=f"1340000{user_id:04d}",
            password_hash=hash_password(REVIEW_PASSWORD),
            department_id=1,
            status="active",
            must_change_password=must_change,
        )
    )
    db.flush()
    db.add(UserRole(user_id=user_id, role_id=role_id))
    db.commit()


def test_sales_only_direct_grant_cannot_write_other_orders(client, order_env, db: Session) -> None:
    """H1：纯 sales 即使被直接授予 case.update/dispatch.update，也仅能写本人报单。"""
    other = _signed_order(client, order_env)  # admin 的订单、跟单人 admin
    unassigned = _create_order(client)
    _grant(db, 2, ("order.case.update", "order.dispatch.update"))
    _login(client, "viewer", VIEWER_PASSWORD)

    approved = client.post(
        f"{ORDERS}/{other['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 403, approved.text
    assert approved.json()["code"] == 40301
    dispatched = client.patch(
        f"{ORDERS}/{unassigned['id']}/dispatch",
        json=_dispatch_payload(order_env, follow_up_id=2),
        headers=ORIGIN,
    )
    assert dispatched.status_code == 403, dispatched.text
    assert dispatched.json()["code"] == 40301
    db.expire_all()
    other_row = db.get(MortgageOrder, other["id"])
    unassigned_row = db.get(MortgageOrder, unassigned["id"])
    assert other_row is not None and other_row.approval_result == "pending"
    assert unassigned_row is not None and unassigned_row.stage == "dispatch"


def test_all_scope_without_order_view_permission_cannot_read_detail_or_attachments(
    client, order_env, db: Session
) -> None:
    """H2：data_scope=all 但无订单查看权限，不能绕过列表权限读详情/附件。"""
    _add_role_user(
        db,
        role_id=190,
        code="review4_all_no_order",
        permissions=("merchant.store.view",),
        data_scope="all",
        user_id=190,
        account="review4_all_no_order",
    )
    _add_role_user(
        db,
        role_id=191,
        code="review4_all_with_view",
        permissions=("order.case.view",),
        data_scope="all",
        user_id=191,
        account="review4_all_with_view",
    )
    order = _signed_order(client, order_env)

    _login(client, "review4_all_no_order", REVIEW_PASSWORD)
    assert client.get(f"{ORDERS}?page_size=100", headers=ORIGIN).status_code == 403
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).status_code == 403
    assert client.get(f"{ORDERS}?scope=ops", headers=ORIGIN).status_code == 403
    for path in (
        f"{ORDERS}/{order['id']}",
        f"{ORDERS}/{order['id']}?scope=ops",
        f"{ORDERS}/{order['id']}/attachments",
    ):
        response = client.get(path, headers=ORIGIN)
        assert response.status_code == 403, (path, response.text)
        assert "测试客户甲" not in response.text and "13800001111" not in response.text

    # all + 显式 case.view：保持全量读（与列表同口径）。
    _login(client, "review4_all_with_view", REVIEW_PASSWORD)
    detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    assert detail.json()["customer_name"] == "测试客户甲"
    assert client.get(f"{ORDERS}?page_size=100", headers=ORIGIN).status_code == 200


def test_sales_view_strips_institution_full_names_and_company_rates(
    client, order_env, db: Session
) -> None:
    """M2/M3：销售视图不下发机构全称与 policy_snapshot 公司端费率。"""
    branch = db.get(BankBranch, order_env["branch_id"])
    assert branch is not None
    bank = db.get(Bank, branch.bank_id)
    assert bank is not None
    store, agent = _store_with_agent(db, 2, "审查四号门店", "审查四号经纪人")
    _login(client, "viewer", VIEWER_PASSWORD)
    own = _create_order(
        client,
        store_id=store.id,
        agent_id=agent.id,
        intention_bank_id=bank.id,
        intention_bank_name=bank.name,
        intention_bank_short=bank.short_name,
    )
    _login(client)
    _dispatch(client, own["id"], order_env, follow_up_id=1)
    signed = client.post(f"{ORDERS}/{own['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN)
    assert signed.status_code == 200, signed.text
    approved = client.post(
        f"{ORDERS}/{own['id']}/approval",
        json=_approval_payload(approval_bank_name=branch.full_name),
        headers=ORIGIN,
    )
    assert approved.status_code == 200, approved.text

    _login(client, "viewer", VIEWER_PASSWORD)
    detail = client.get(f"{ORDERS}/{own['id']}?scope=sales", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["bank_full_name"] is None
    assert body["approval_bank_name"] is None
    assert body["intention_bank_name"] is None
    snapshot = body["policy_snapshot"] or {}
    assert snapshot and not any(key.startswith("company_") for key in snapshot)
    assert "company_pub_rate" not in detail.text and "company_pri_rate" not in detail.text
    listing = client.get(f"{ORDERS}?scope=sales&page_size=100", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    item = next(row for row in listing.json()["items"] if row["id"] == own["id"])
    assert item["approval_bank_name"] is None
    assert not any(key.startswith("company_") for key in (item["policy_snapshot"] or {}))

    # 管理员全量视图仍保留公司端费率与机构全称（不影响财务计算来源）。
    _login(client)
    admin_detail = client.get(f"{ORDERS}/{own['id']}", headers=ORIGIN).json()
    assert admin_detail["approval_bank_name"] == branch.full_name
    assert admin_detail["policy_snapshot"]["company_pub_rate"] is not None


def test_must_change_password_blocks_detail_and_attachment_summary(
    client, order_env, db: Session
) -> None:
    """M4：强制改密期间列表/详情/附件摘要统一 40303，不泄露 PII。"""
    _add_role_user(
        db,
        role_id=192,
        code="review4_change_pwd",
        permissions=("order.case.view", "order.dispatch.view"),
        user_id=192,
        account="review4_change_pwd",
        must_change=True,
    )
    order = _create_order(client)
    _login(client, "review4_change_pwd", REVIEW_PASSWORD)
    for path in (f"{ORDERS}/{order['id']}", f"{ORDERS}/{order['id']}/attachments"):
        response = client.get(path, headers=ORIGIN)
        assert response.status_code == 403, (path, response.text)
        assert response.json()["code"] == 40303
        assert "测试客户甲" not in response.text
    for path in (f"{ORDERS}?scope=ops", f"{ORDERS}/stats"):
        response = client.get(path, headers=ORIGIN)
        assert response.status_code == 403, (path, response.text)
        assert response.json()["code"] == 40303
        assert "测试客户甲" not in response.text


def test_nul_characters_return_422_with_field_errors(client, order_env) -> None:
    """M5：NUL 字符进入 keyword/文本字段返回 422，不再 DataError 500。"""
    bad_keyword = client.get(f"{ORDERS}?keyword=a%00b", headers=ORIGIN)
    assert bad_keyword.status_code == 422, bad_keyword.text
    assert bad_keyword.json()["fieldErrors"]["keyword"] == "格式不正确"

    created = client.post(
        ORDERS,
        json=_order_payload(special_note="异常\x00备注"),
        headers=ORIGIN,
    )
    assert created.status_code == 422, created.text
    assert created.json()["fieldErrors"]["special_note"] == "不能包含空字符"

    signed = _signed_order(client, order_env)
    approval = client.post(
        f"{ORDERS}/{signed['id']}/approval",
        json=_approval_payload(approval_note="备注\x00异常"),
        headers=ORIGIN,
    )
    assert approval.status_code == 422, approval.text
    assert approval.json()["fieldErrors"]["approval_note"] == "不能包含空字符"

    sales_fields = client.patch(
        f"{ORDERS}/{signed['id']}/sales-fields",
        json={"special_note": "备注\x00异常"},
        headers=ORIGIN,
    )
    assert sales_fields.status_code == 422, sales_fields.text
    assert sales_fields.json()["fieldErrors"]["special_note"] == "不能包含空字符"

    cancel = client.post(
        f"{ORDERS}/{signed['id']}/cancel", json={"reason": "原因\x00异常"}, headers=ORIGIN
    )
    assert cancel.status_code == 422, cancel.text
    assert cancel.json()["fieldErrors"]["reason"] == "不能包含空字符"


def test_model_validators_return_field_errors(client, order_env, db: Session) -> None:
    """M6：跨字段校验 422 必须带 fieldErrors，键落到实际请求字段。"""
    created = client.post(
        ORDERS,
        json=_order_payload(
            contract_amount="100.00", loan_amount="200.00", commercial_loan_amount="200.00"
        ),
        headers=ORIGIN,
    )
    assert created.status_code == 422, created.text
    assert created.json()["fieldErrors"]["loan_amount"] == "按揭金额不能大于合同价"

    supervision = client.post(
        ORDERS,
        json=_order_payload(
            supervision="纯监管", supervision_agency=None, supervision_agency_name=None
        ),
        headers=ORIGIN,
    )
    assert supervision.status_code == 422, supervision.text
    assert "supervision_agency" in supervision.json()["fieldErrors"]
    other_agency = client.post(
        ORDERS,
        json=_order_payload(
            supervision="纯监管",
            supervision_agency="其他",
            supervision_agency_name=None,
        ),
        headers=ORIGIN,
    )
    assert other_agency.status_code == 422, other_agency.text
    assert "supervision_agency_name" in other_agency.json()["fieldErrors"]

    order = _create_order(client)
    _dispatch(client, order["id"], order_env)
    sign = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(supervision="暂不确定"),
        headers=ORIGIN,
    )
    assert sign.status_code == 422, sign.text
    assert "supervision" in sign.json()["fieldErrors"]
    sign_cost = client.post(
        f"{ORDERS}/{order['id']}/sign-confirm",
        json=_sign_payload(has_cost=True, cost_amount=None),
        headers=ORIGIN,
    )
    assert sign_cost.status_code == 422, sign_cost.text
    assert "cost_amount" in sign_cost.json()["fieldErrors"]

    signed = _signed_order(client, order_env)
    missing_bank = client.post(
        f"{ORDERS}/{signed['id']}/approval",
        json=_approval_payload(approval_bank_name=None),
        headers=ORIGIN,
    )
    assert missing_bank.status_code == 422, missing_bank.text
    assert "approval_bank_name" in missing_bank.json()["fieldErrors"]
    zero_amount = client.post(
        f"{ORDERS}/{signed['id']}/approval",
        json=_approval_payload(approval_amount="0.00"),
        headers=ORIGIN,
    )
    assert zero_amount.status_code == 422, zero_amount.text
    assert "approval_amount" in zero_amount.json()["fieldErrors"]
    missing_condition = client.post(
        f"{ORDERS}/{signed['id']}/approval",
        json=_approval_payload(disbursement_condition=None),
        headers=ORIGIN,
    )
    assert missing_condition.status_code == 422, missing_condition.text
    assert "disbursement_condition" in missing_condition.json()["fieldErrors"]
    reject_no_reason = client.post(
        f"{ORDERS}/{signed['id']}/business-confirm",
        json={"result": "rejected", "reason": None},
        headers=ORIGIN,
    )
    assert reject_no_reason.status_code == 422, reject_no_reason.text
    assert "reason" in reject_no_reason.json()["fieldErrors"]


def test_dispatch_clearing_receiver_clears_receiver_name(client, order_env, db: Session) -> None:
    """M8：派单清空接待人时 receiver_id 与 receiver_name 同步清空。"""
    order = _create_order(client, receiver_id=2)
    assert order["receiver_id"] == 2 and order["receiver_name"] == "李四"
    updated = _dispatch(client, order["id"], order_env)
    assert updated["receiver_id"] is None
    assert updated["receiver_name"] is None
    db.expire_all()
    row = db.get(MortgageOrder, order["id"])
    assert row is not None and row.receiver_id is None and row.receiver_name is None


def test_pure_fund_tiered_policy_does_not_require_min_tier(client, order_env, db: Session) -> None:
    """M3：纯公积金（政策基数 0）遇到分档政策最低档 >0 时��应误拒。"""
    branch = db.get(BankBranch, order_env["branch_id"])
    assert branch is not None
    # 把当前政策改为仅档位（版本级费率为空），最低档 100 万。
    existing = list(
        db.scalars(select(BankPolicyVersion).where(BankPolicyVersion.branch_id == branch.id))
    )
    for version in existing:
        version.pub_rate = None
        version.pri_rate = None
        version.company_pub_rate = None
        version.company_pri_rate = None
        version.company_sub_rate = None
        version.stage_mode = None
        version.stage_value = None
        version.special_mode = None
        version.special_value = None
    newest = max(existing, key=lambda version: version.version_no)
    db.add(
        BankPolicyRateTier(
            policy_version_id=newest.id,
            min_amount=Decimal("1000000.00"),
            pub_rate=Decimal("5.000"),
            pri_rate=Decimal("6.000"),
            company_pub_rate=Decimal("5.500"),
            company_pri_rate=Decimal("6.500"),
            company_sub_rate=Decimal("1.100"),
        )
    )
    db.commit()

    selection = resolve_sales_policy(
        db,
        branch_id=branch.id,
        policy_date=TODAY,
        loan_amount=Decimal("0"),
        side="pri",
        stage_applied=False,
        special_applied=False,
    )
    assert selection.rate == Decimal("0")
    assert selection.amount == Decimal("0")
    assert selection.version_no == newest.version_no
    snapshot = resolve_policy_snapshot(db, None, branch.id, TODAY, Decimal("0"))  # type: ignore[arg-type]
    assert snapshot["version_no"] == newest.version_no
    assert selection.side == "pri"

    # 非零金额仍按最低档校验（50 万低于 100 万最低档应拒绝）。
    with pytest.raises(AppError) as excinfo:
        resolve_sales_policy(
            db,
            branch_id=branch.id,
            policy_date=TODAY,
            loan_amount=Decimal("500000"),
            side="pri",
            stage_applied=False,
            special_applied=False,
        )
    assert excinfo.value.status_code == 422
