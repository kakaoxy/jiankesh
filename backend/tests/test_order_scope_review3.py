"""第三轮审查回归：多角色销售脱敏、写接口数据范围与改派字段错误键。

覆盖：
- sales + 无关自定义角色仍按 sales-only 收窄/脱敏；
- sales + order.dispatch.view 按合并权限走跟单视图；
- 范围外 custom case.view+case.update 写 approval 403、不改库、不写审计、不泄 PII；
- 范围外 custom case.update+appointment.update 仍可代业务确认（既有规则），但响应脱敏；
- 范围内跟单、管理员、纯销售既有写入仍成功；
- 改派 422/404 fieldErrors 使用 to_branch_id/to_officer_id。
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session
from test_orders import (
    ORDERS,
    ORIGIN,
    _approval_payload,
    _create_order,
    _dispatch,
    _dispatch_payload,
    _grant,
    _login,
    _sign_payload,
    _signed_order,
    _store_with_agent,
    order_env,
)

from app.core.security import hash_password
from app.models import (
    AuditLog,
    MortgageOrder,
    OrderEvent,
    Role,
    RolePermission,
    User,
    UserRole,
)

_ORDER_ENV_FIXTURE = order_env
AUDIT_PASSWORD = "AuditScopePass123!"
PII_NAME = "测试客户甲"
PII_PHONE = "13800001111"
PII_ID_CARD = "310101199001011234"


def _add_user_with_role(
    db: Session,
    *,
    role_id: int,
    code: str,
    user_id: int,
    account: str,
    permissions: tuple[str, ...],
) -> None:
    """在独立测试库里建一个自定义角色与成员（假数据、无真实 PII）。"""
    db.add(Role(id=role_id, code=code, name=f"审查三号角色{role_id}", data_scope="self"))
    db.flush()
    db.add_all([RolePermission(role_id=role_id, permission_key=key) for key in permissions])
    db.add(
        User(
            id=user_id,
            name=f"审查三号用户{user_id}",
            account=account,
            phone=f"1370000{user_id:04d}",
            password_hash=hash_password(AUDIT_PASSWORD),
            department_id=1,
            status="active",
            must_change_password=False,
        )
    )
    db.flush()
    db.add(UserRole(user_id=user_id, role_id=role_id))
    db.commit()


def _audit_count(db: Session, action_code: str) -> int:
    db.expire_all()
    count = db.scalar(
        select(func.count()).select_from(AuditLog).where(AuditLog.action_code == action_code)
    )
    return count or 0


def _masked(value: object) -> bool:
    return isinstance(value, str) and "*" in value and value != PII_NAME


def test_multirole_sales_with_unrelated_role_stays_masked_and_scoped(
    client, order_env, db: Session
) -> None:
    """H-1：sales 叠加仅有 bank.policy.view 的自定义角色，不得脱离 sales-only。"""
    other = _create_order(client)  # 管理员（id=1）名下的未分配单，销售 2 不应看到
    store, agent = _store_with_agent(db, 2, "多角色销售门店", "多角色销售经纪人")
    _grant(db, 2, ("order.case.view",))
    mine = _create_order(
        client,
        sales_id=2,
        store_id=store.id,
        store_name=None,
        agent_id=agent.id,
        agent_name=None,
    )
    _add_user_with_role(
        db,
        role_id=70,
        code="audit_unrelated_bank_role",
        user_id=70,
        account="audit_unrelated",
        permissions=("bank.policy.view",),
    )
    db.add(UserRole(user_id=2, role_id=70))
    db.commit()

    _login(client, "viewer", "Viewer@12345")
    listing = client.get(ORDERS, headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    payload = listing.json()
    assert payload["total"] == 1, payload
    assert [item["id"] for item in payload["items"]] == [mine["id"]]
    item = payload["items"][0]
    assert _masked(item["customer_name"]), item
    assert "*" in item["customer_phone"] and "*" in item["customer_id_card"]
    assert PII_NAME not in str(item) and PII_PHONE not in str(item)

    denied = client.get(f"{ORDERS}/{other['id']}", headers=ORIGIN)
    assert denied.status_code == 403, denied.text
    assert denied.json()["code"] == 40301
    assert PII_PHONE not in denied.text

    own = client.get(f"{ORDERS}/{mine['id']}", headers=ORIGIN)
    assert own.status_code == 200, own.text
    body = own.json()
    assert body["customer_name"] == item["customer_name"]
    assert "*" in body["customer_phone"]
    assert "*" in body["customer_id_card"]
    assert PII_PHONE not in own.text
    assert client.get(f"{ORDERS}?scope=all", headers=ORIGIN).status_code == 403

    # 再验证“sales + 仅有 case.view 的追加角色”仍不脱离 sales-only。
    db.add(RolePermission(role_id=70, permission_key="order.case.view"))
    db.commit()
    _login(client, "viewer", "Viewer@12345")
    again = client.get(ORDERS, headers=ORIGIN)
    assert again.status_code == 200, again.text
    assert again.json()["total"] == 1
    assert _masked(again.json()["items"][0]["customer_name"])
    still_denied = client.get(f"{ORDERS}/{other['id']}", headers=ORIGIN)
    assert still_denied.status_code == 403, still_denied.text


def test_sales_with_dispatch_view_role_uses_follow_up_view(client, order_env, db: Session) -> None:
    """sales + order.dispatch.view 属于合并权限：可见未分配单（跟单视图全量）。"""
    other = _create_order(client)
    _add_user_with_role(
        db,
        role_id=71,
        code="audit_dispatch_viewer",
        user_id=71,
        account="audit_dispatch_viewer",
        permissions=("order.dispatch.view",),
    )
    db.add(UserRole(user_id=2, role_id=71))
    db.commit()

    _login(client, "viewer", "Viewer@12345")
    detail = client.get(f"{ORDERS}/{other['id']}", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["customer_name"] == PII_NAME
    assert body["customer_phone"] == PII_PHONE
    assert body["customer_id_card"] == PII_ID_CARD

    listing = client.get(ORDERS, headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    rows = listing.json()["items"]
    assert other["id"] in [item["id"] for item in rows]
    row = next(item for item in rows if item["id"] == other["id"])
    assert row["customer_name"] == PII_NAME
    assert row["customer_phone"] == PII_PHONE


def test_out_of_scope_case_update_role_cannot_approve_and_no_pii_leak(
    client, order_env, db: Session
) -> None:
    """H-2：范围外自定义角色（case.view+case.update）审批他人订单必须 403，先于写入/审计。"""
    order = _signed_order(client, order_env)
    order_id = order["id"]
    _add_user_with_role(
        db,
        role_id=72,
        code="audit_out_of_scope_case_update",
        user_id=72,
        account="audit_out_of_scope",
        permissions=("order.case.view", "order.case.update"),
    )

    _login(client, "audit_out_of_scope", AUDIT_PASSWORD)
    assert client.get(f"{ORDERS}/{order_id}", headers=ORIGIN).status_code == 403
    assert client.get(ORDERS, headers=ORIGIN).json()["total"] == 0

    events_before = db.scalar(
        select(func.count()).select_from(OrderEvent).where(OrderEvent.order_id == order_id)
    )
    audit_before = _audit_count(db, "order.approval")
    rejected = client.post(
        f"{ORDERS}/{order_id}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert rejected.status_code == 403, rejected.text
    assert rejected.json()["code"] == 40301
    assert PII_NAME not in rejected.text and PII_PHONE not in rejected.text
    assert "customer_phone" not in rejected.text and "customer_id_card" not in rejected.text

    db.expire_all()
    stored = db.get(MortgageOrder, order_id)
    assert stored is not None
    assert stored.stage == "approval"
    assert stored.approval_result == "pending"
    assert stored.approval_date is None
    assert stored.approval_bank_name is None
    assert stored.business_confirm == "pending"
    events_after = db.scalar(
        select(func.count()).select_from(OrderEvent).where(OrderEvent.order_id == order_id)
    )
    assert events_after == events_before
    assert _audit_count(db, "order.approval") == audit_before == 0

    # 同一范围外角色也不能对他人订单提改派。
    reassign = client.post(
        f"{ORDERS}/{order_id}/reassignments",
        json={
            "to_branch_id": order_env["branch_id"],
            "to_officer_id": order_env["officer_id"],
            "reason": "越权改派测试",
        },
        headers=ORIGIN,
    )
    assert reassign.status_code == 403, reassign.text
    assert reassign.json()["code"] == 40301


def test_out_of_scope_case_update_business_confirm_still_allowed_but_masked(
    client, order_env, db: Session
) -> None:
    """既有“case.update 可代业务确认”不放宽也不扩大；范围外放行时必须脱敏。"""
    order = _signed_order(client, order_env)
    order_id = order["id"]
    approved = client.post(
        f"{ORDERS}/{order_id}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["business_confirm"] == "pending"

    _add_user_with_role(
        db,
        role_id=73,
        code="audit_business_confirm_proxy",
        user_id=73,
        account="audit_bc_proxy",
        permissions=("order.case.view", "order.case.update", "order.appointment.update"),
    )
    _login(client, "audit_bc_proxy", AUDIT_PASSWORD)
    assert client.get(f"{ORDERS}/{order_id}", headers=ORIGIN).status_code == 403

    confirmed = client.post(
        f"{ORDERS}/{order_id}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    body = confirmed.json()
    assert body["business_confirm"] == "confirmed"
    assert body["business_confirmed_by_name"] == "审查三号用户73"
    assert _masked(body["customer_name"]), body["customer_name"]
    assert "*" in body["customer_phone"] and "*" in body["customer_id_card"]
    assert body["bank_full_name"] is None
    assert PII_NAME not in confirmed.text and PII_PHONE not in confirmed.text


def test_in_scope_followup_admin_and_pure_sales_writes_still_work(
    client, order_env, db: Session
) -> None:
    """既有成功路径不回退：管理员/范围内跟单全量；纯 sales-only+case.update 可写且脱敏。"""
    # 1) 管理员：全量响应。
    admin_order = _signed_order(client, order_env)
    admin_approved = client.post(
        f"{ORDERS}/{admin_order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert admin_approved.status_code == 200, admin_approved.text
    admin_body = admin_approved.json()
    assert admin_body["customer_name"] == PII_NAME
    assert admin_body["customer_phone"] == PII_PHONE
    assert admin_body["bank_full_name"] is not None

    # 2) 范围内跟单（follow_up_id == 自己）：签单确认 + 审批均成功，且按范围内跟单返回全量。
    _add_user_with_role(
        db,
        role_id=74,
        code="audit_in_scope_followup",
        user_id=74,
        account="audit_in_scope",
        permissions=("order.case.view", "order.case.update"),
    )
    follow_order = _create_order(client)
    _dispatch(client, follow_order["id"], order_env, follow_up_id=74)
    _login(client, "audit_in_scope", AUDIT_PASSWORD)
    signed = client.post(
        f"{ORDERS}/{follow_order['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert signed.status_code == 200, signed.text
    signed_body = signed.json()
    assert signed_body["customer_name"] == PII_NAME
    assert signed_body["customer_phone"] == PII_PHONE
    follow_approved = client.post(
        f"{ORDERS}/{follow_order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert follow_approved.status_code == 200, follow_approved.text
    assert follow_approved.json()["customer_name"] == PII_NAME
    assert follow_approved.json()["approval_result"] == "approved"

    # 3) 纯 sales-only（role codes 恰为 sales）即使额外授予 case.update，也只能写本人报单；
    #    写他人订单必须 403 且不产生任何写入（范围守卫不再对 sales-only 无条件放行）。
    _login(client)
    sales_order = _signed_order(client, order_env)
    _grant(db, 2, ("order.case.update",))
    _login(client, "viewer", "Viewer@12345")
    denied_other = client.post(
        f"{ORDERS}/{sales_order['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert denied_other.status_code == 403, denied_other.text
    assert denied_other.json()["code"] == 40301
    db.expire_all()
    other_row = db.get(MortgageOrder, sales_order["id"])
    assert other_row is not None and other_row.approval_result == "pending"

    # 本人报单仍可写，且响应按销售视图脱敏。
    store, agent = _store_with_agent(db, 2, "纯销售本人门店", "纯销售本人经纪人")
    _login(client, "viewer", "Viewer@12345")
    sales_own = _create_order(client, store_id=store.id, agent_id=agent.id)
    _login(client)
    _dispatch(client, sales_own["id"], order_env, follow_up_id=1)
    _login(client, "viewer", "Viewer@12345")
    sales_approved = client.post(
        f"{ORDERS}/{sales_own['id']}/sign-confirm", json=_sign_payload(), headers=ORIGIN
    )
    assert sales_approved.status_code == 200, sales_approved.text
    assert _masked(sales_approved.json()["customer_name"])
    sales_approved = client.post(
        f"{ORDERS}/{sales_own['id']}/approval", json=_approval_payload(), headers=ORIGIN
    )
    assert sales_approved.status_code == 200, sales_approved.text
    sales_body = sales_approved.json()
    assert _masked(sales_body["customer_name"]), sales_body["customer_name"]
    assert "*" in sales_body["customer_phone"] and "*" in sales_body["customer_id_card"]
    assert sales_body["bank_full_name"] is None
    assert sales_body["approval_result"] == "approved"


def test_reassignment_field_errors_use_to_keys(client, order_env) -> None:
    """L-1：改派错误键必须与 OrderReassignmentCreate / 前端字段一致。"""
    order = _signed_order(client, order_env)
    order_id = order["id"]

    same = client.post(
        f"{ORDERS}/{order_id}/reassignments",
        json={
            "to_branch_id": order_env["branch_id"],
            "to_officer_id": order_env["officer_id"],
            "reason": "同目标改派测试",
        },
        headers=ORIGIN,
    )
    assert same.status_code == 422, same.text
    same_body = same.json()
    assert same_body["code"] == 42237
    assert set(same_body["fieldErrors"]) == {"to_branch_id", "to_officer_id"}
    assert "target_branch_id" not in same_body
    assert {item["loc"][-1] for item in same_body["detail"]} == {"to_branch_id", "to_officer_id"}

    missing_branch = client.post(
        f"{ORDERS}/{order_id}/reassignments",
        json={
            "to_branch_id": 2_147_483_647,
            "to_officer_id": order_env["officer_id"],
            "reason": "不存在机构改派测试",
        },
        headers=ORIGIN,
    )
    assert missing_branch.status_code == 404, missing_branch.text
    assert missing_branch.json()["fieldErrors"] == {"to_branch_id": "银行机构不存在"}
    assert missing_branch.json()["detail"][0]["loc"] == ["body", "to_branch_id"]

    missing_officer = client.post(
        f"{ORDERS}/{order_id}/reassignments",
        json={
            "to_branch_id": order_env["branch_id"],
            "to_officer_id": 2_147_483_647,
            "reason": "不存在信贷员改派测试",
        },
        headers=ORIGIN,
    )
    assert missing_officer.status_code == 404, missing_officer.text
    assert missing_officer.json()["fieldErrors"] == {"to_officer_id": "信贷员不属于该机构"}
    assert missing_officer.json()["detail"][0]["loc"] == ["body", "to_officer_id"]


def test_out_of_scope_custom_followup_blocked_on_other_write_paths(
    client, order_env, db: Session
) -> None:
    """H-2：范围外自定义跟单在派单/签单/取消/上传/过户维护同样 403，且先于任何写入。"""
    order = _create_order(client)
    _dispatch(client, order["id"], order_env)  # 管理员派给自己：stage=sign, follow_up_id=1
    order_id = order["id"]
    _add_user_with_role(
        db,
        role_id=75,
        code="audit_broad_followup",
        user_id=75,
        account="audit_broad_followup",
        permissions=(
            "order.case.view",
            "order.case.update",
            "order.dispatch.update",
            "order.appointment.update",
        ),
    )
    events_before = db.scalar(
        select(func.count()).select_from(OrderEvent).where(OrderEvent.order_id == order_id)
    )

    _login(client, "audit_broad_followup", AUDIT_PASSWORD)
    attempts = (
        (
            "dispatch",
            client.patch(
                f"{ORDERS}/{order_id}/dispatch",
                json=_dispatch_payload(order_env),
                headers=ORIGIN,
            ),
        ),
        (
            "sign-confirm",
            client.post(f"{ORDERS}/{order_id}/sign-confirm", json=_sign_payload(), headers=ORIGIN),
        ),
        (
            "cancel",
            client.post(
                f"{ORDERS}/{order_id}/cancel", json={"reason": "越权取消测试"}, headers=ORIGIN
            ),
        ),
        (
            "upload",
            client.post(
                f"{ORDERS}/{order_id}/attachments",
                files={"file": ("越权附件.png", b"\x89PNG\r\n\x1a\n" + b"fake" * 4, "image/png")},
                data={"stage": "disbursed", "category": "receipt"},
                headers=ORIGIN,
            ),
        ),
        (
            "transfer-maintenance",
            client.put(
                f"{ORDERS}/{order_id}/transfer-maintenance/transfer",
                json={"date": date.today().isoformat()},
                headers=ORIGIN,
            ),
        ),
    )
    for label, response in attempts:
        assert response.status_code == 403, f"{label}: {response.status_code} {response.text}"
        assert response.json()["code"] == 40301, f"{label}: {response.text}"
        assert PII_NAME not in response.text and PII_PHONE not in response.text

    db.expire_all()
    stored = db.get(MortgageOrder, order_id)
    assert stored is not None
    assert stored.stage == "sign"
    assert stored.follow_up_id == 1
    assert stored.order_no is None
    events_after = db.scalar(
        select(func.count()).select_from(OrderEvent).where(OrderEvent.order_id == order_id)
    )
    assert events_after == events_before
