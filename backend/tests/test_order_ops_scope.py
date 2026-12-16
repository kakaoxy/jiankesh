"""P1-02 跟单工作台数据范围（032 D5 / AC-18）：scope=ops 准入与数据范围。

覆盖：
- (a) 纯销售（真实 SALES_DEFAULTS 自带 order.case.view）调用 scope=ops 的列表/统计/详情
      （含本人单）一律 403；scope=sales 列表/详情 200 且脱敏；
- (b) sales + order.dispatch.view 双角色：scope=ops 仅未分配 + 本人跟单且全量；他人跟单
      详情 scope=ops 403；本人报单 scope=ops 不回落销售视图、scope=sales 返回脱敏；
- (c) operations 用户 scope=ops 仅未分配 + 本人跟单；
- (d) admin / finance scope=ops 全量；
- (e) 既有无 scope 的列表/统计/详情行为不回归；
- sales-only 优先：角色恰为 sales 时，即使被直接授予 dispatch.view/case.update 仍不得进跟单台；
- 仅持 order.case.view 的自定义角色不满足跟单身份，scope=ops 拒绝。

测试数据全部为虚构客户与机构，禁止真实 PII。
"""

from __future__ import annotations

from sqlalchemy.orm import Session
from test_orders import (
    ORDERS,
    ORIGIN,
    _create_order,
    _dispatch,
    _grant,
    _login,
    _store_with_agent,
    order_env,
)

from app.core.business_permissions import (
    FINANCE_DEFAULTS,
    OPERATIONS_DEFAULTS,
    SALES_DEFAULTS,
)
from app.core.security import hash_password
from app.models import Role, RolePermission, User, UserRole

_ORDER_ENV_FIXTURE = order_env

PASSWORD = "AuditScopePass123!"
PII_NAME = "测试客户甲"
PII_PHONE = "13800001111"
PII_ID_CARD = "310101199001011234"
MASKED_NAME = "测**"
MASKED_PHONE = "138****1111"
MASKED_ID_CARD = "310101********1234"
SALES_PASSWORD = "Viewer@12345"


def _add_role(
    db: Session,
    *,
    role_id: int,
    code: str,
    permissions: tuple[str, ...],
    data_scope: str = "self",
) -> None:
    """在独立测试库里建角色并授予权限（假数据）。"""
    db.add(Role(id=role_id, code=code, name=f"范围测试角色{role_id}", data_scope=data_scope))
    db.flush()
    db.add_all(
        [RolePermission(role_id=role_id, permission_key=key) for key in sorted(set(permissions))]
    )
    db.commit()


def _add_user(db: Session, *, user_id: int, account: str, role_ids: tuple[int, ...]) -> None:
    """建一个已激活、已改密的测试用户并挂角色。"""
    db.add(
        User(
            id=user_id,
            name=f"范围测试用户{user_id}",
            account=account,
            phone=f"1370000{user_id:04d}",
            password_hash=hash_password(PASSWORD),
            department_id=1,
            status="active",
            must_change_password=False,
        )
    )
    db.flush()
    db.add_all([UserRole(user_id=user_id, role_id=role_id) for role_id in role_ids])
    db.commit()


def _assert_denied(response) -> None:
    assert response.status_code == 403, response.text
    payload = response.json()
    assert payload["code"] == 40301
    assert payload["message"] == "无访问权限"
    assert PII_NAME not in response.text
    assert PII_PHONE not in response.text
    assert PII_ID_CARD not in response.text


def _assert_full(item: dict) -> None:
    assert item["customer_name"] == PII_NAME
    assert item["customer_phone"] == PII_PHONE
    assert item["customer_id_card"] == PII_ID_CARD


def _assert_masked(item: dict) -> None:
    assert item["customer_name"] == MASKED_NAME
    assert item["customer_phone"] == MASKED_PHONE
    assert item["customer_id_card"] == MASKED_ID_CARD
    assert item["bank_full_name"] is None


def test_pure_sales_with_real_defaults_cannot_use_ops_scope(client, order_env, db: Session) -> None:
    """(a) 真实销售默认权限自带 order.case.view，仍不得以跟单工作台拉取订单。"""
    assert "order.case.view" in SALES_DEFAULTS
    _grant(db, 2, SALES_DEFAULTS)

    unassigned = _create_order(client)  # 管理员报单、未分配
    assigned_admin = _create_order(client)
    _dispatch(client, assigned_admin["id"], order_env, follow_up_id=1)

    store, agent = _store_with_agent(db, 2, "范围销售门店", "范围销售经纪人")
    _login(client, "viewer", SALES_PASSWORD)
    own = _create_order(client, store_id=store.id, agent_id=agent.id)
    assert own["sales_id"] == 2
    _login(client)
    _dispatch(client, own["id"], order_env, follow_up_id=1)  # 本人报单，跟单人为他人

    _login(client, "viewer", SALES_PASSWORD)
    # scope=ops：列表、统计、详情（含本人单与未分配单）全部 403，不泄露任何视图。
    for path in (
        f"{ORDERS}?scope=ops",
        f"{ORDERS}/stats?scope=ops",
        f"{ORDERS}/{own['id']}?scope=ops",
        f"{ORDERS}/{unassigned['id']}?scope=ops",
    ):
        _assert_denied(client.get(path, headers=ORIGIN))

    # scope=sales：仅本人报单，且敏感字段脱敏。
    listing = client.get(f"{ORDERS}?scope=sales&page_size=100", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    payload = listing.json()
    assert payload["total"] == 1
    assert [item["id"] for item in payload["items"]] == [own["id"]]
    _assert_masked(payload["items"][0])
    assert PII_NAME not in listing.text and PII_PHONE not in listing.text
    assert PII_ID_CARD not in listing.text

    detail = client.get(f"{ORDERS}/{own['id']}?scope=sales", headers=ORIGIN)
    assert detail.status_code == 200, detail.text
    _assert_masked(detail.json())
    assert PII_NAME not in detail.text and PII_PHONE not in detail.text
    _assert_denied(client.get(f"{ORDERS}/{unassigned['id']}?scope=sales", headers=ORIGIN))
    _assert_denied(client.get(f"{ORDERS}/{assigned_admin['id']}?scope=sales", headers=ORIGIN))

    stats = client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    assert stats.json()["total"] == 1
    assert stats.json()["sales_total"] == 1

    # (e) 无 scope 兼容：纯销售仍仅本人、脱敏；未分配/他人单 403。
    legacy = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert legacy.status_code == 200, legacy.text
    assert legacy.json()["total"] == 1
    assert [item["id"] for item in legacy.json()["items"]] == [own["id"]]
    _assert_masked(legacy.json()["items"][0])
    legacy_detail = client.get(f"{ORDERS}/{own['id']}", headers=ORIGIN)
    assert legacy_detail.status_code == 200, legacy_detail.text
    _assert_masked(legacy_detail.json())
    _assert_denied(client.get(f"{ORDERS}/{unassigned['id']}", headers=ORIGIN))
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["total"] == 1


def test_pure_sales_role_with_direct_follow_up_grants_stays_sales_only(
    client, order_env, db: Session
) -> None:
    """sales-only 优先：角色恰为 sales 时，直接授予 dispatch.view/case.update 仍不得进跟单台。"""
    _grant(db, 2, SALES_DEFAULTS)
    _grant(db, 2, ("order.dispatch.view", "order.case.update"))

    unassigned = _create_order(client)  # 未分配单、本人跟单，跟单视图本应可见
    store, agent = _store_with_agent(db, 2, "纯销售授权门店", "纯销售授权经纪人")
    _login(client, "viewer", SALES_PASSWORD)
    own = _create_order(client, store_id=store.id, agent_id=agent.id)
    _login(client)
    _dispatch(client, own["id"], order_env, follow_up_id=2)

    _login(client, "viewer", SALES_PASSWORD)
    for path in (
        f"{ORDERS}?scope=ops",
        f"{ORDERS}/stats?scope=ops",
        f"{ORDERS}/{own['id']}?scope=ops",
        f"{ORDERS}/{unassigned['id']}?scope=ops",
    ):
        _assert_denied(client.get(path, headers=ORIGIN))

    # 无 scope 与 scope=sales 仍保持 sales-only：仅本人报单且脱敏，未分配单 403。
    for path in (ORDERS, f"{ORDERS}?scope=sales"):
        listing = client.get(path, headers=ORIGIN)
        assert listing.status_code == 200, listing.text
        assert listing.json()["total"] == 1
        assert [item["id"] for item in listing.json()["items"]] == [own["id"]]
        _assert_masked(listing.json()["items"][0])
    _assert_masked(client.get(f"{ORDERS}/{own['id']}?scope=sales", headers=ORIGIN).json())
    _assert_denied(client.get(f"{ORDERS}/{unassigned['id']}", headers=ORIGIN))


def test_dual_role_sales_follow_up_ops_scope(client, order_env, db: Session) -> None:
    """(b) sales + order.dispatch.view 双角色：ops 仅未分配 + 本人跟单，sales 仅本人脱敏。"""
    _grant(db, 2, SALES_DEFAULTS)
    _add_role(
        db,
        role_id=81,
        code="ops_scope_dispatch_viewer",
        permissions=("order.dispatch.view",),
    )
    db.add(UserRole(user_id=2, role_id=81))
    db.commit()
    store, agent = _store_with_agent(db, 2, "双角色销售门店", "双角色销售经纪人")

    unassigned = _create_order(client)  # 未分配，跟单人 None
    own_follow = _create_order(client)
    _dispatch(client, own_follow["id"], order_env, follow_up_id=2)  # 派给本人跟单
    other_follow = _create_order(client)
    _dispatch(client, other_follow["id"], order_env, follow_up_id=1)  # 他人跟单
    _login(client, "viewer", SALES_PASSWORD)
    own_report = _create_order(client, store_id=store.id, agent_id=agent.id)
    assert own_report["sales_id"] == 2
    _login(client)
    _dispatch(client, own_report["id"], order_env, follow_up_id=1)  # 本人报单，他人跟单

    _login(client, "viewer", SALES_PASSWORD)
    # scope=ops：未分配 + 本人跟单，共 2 单，跟单视图全量明文（非脱敏）。
    listing = client.get(f"{ORDERS}?scope=ops&page_size=100", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    payload = listing.json()
    assert payload["total"] == 2
    by_id = {item["id"]: item for item in payload["items"]}
    assert set(by_id) == {unassigned["id"], own_follow["id"]}
    _assert_full(by_id[unassigned["id"]])
    _assert_full(by_id[own_follow["id"]])
    assert by_id[own_follow["id"]]["bank_full_name"] is not None
    assert by_id[own_follow["id"]]["follow_up_id"] == 2

    # phase 过滤在 ops 数据范围内生效。
    dispatch_only = client.get(f"{ORDERS}?scope=ops&phase=dispatch&page_size=100", headers=ORIGIN)
    assert dispatch_only.status_code == 200, dispatch_only.text
    assert [item["id"] for item in dispatch_only.json()["items"]] == [unassigned["id"]]

    # 统计与列表同口径。
    stats = client.get(f"{ORDERS}/stats?scope=ops", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["total"] == 2
    assert body["sales_total"] == 2
    assert body["phase_counts"]["dispatch"] == 1
    assert body["phase_counts"]["sign"] == 1
    assert body["owners"] == [{"id": 2, "name": "李四"}]
    assert body["banks"] == [{"id": order_env["branch_id"], "name": "测试支行"}]

    # 详情：未分配与本人跟单 200 全量；他人跟单 403；本人报单（他人跟单）scope=ops 403，不回落。
    _assert_full(client.get(f"{ORDERS}/{unassigned['id']}?scope=ops", headers=ORIGIN).json())
    _assert_full(client.get(f"{ORDERS}/{own_follow['id']}?scope=ops", headers=ORIGIN).json())
    _assert_denied(client.get(f"{ORDERS}/{other_follow['id']}?scope=ops", headers=ORIGIN))
    _assert_denied(client.get(f"{ORDERS}/{own_report['id']}?scope=ops", headers=ORIGIN))

    # scope=sales：本人报单 200 脱敏；与 scope=ops 互不串范围。
    sales_listing = client.get(f"{ORDERS}?scope=sales&page_size=100", headers=ORIGIN)
    assert sales_listing.status_code == 200, sales_listing.text
    assert [item["id"] for item in sales_listing.json()["items"]] == [own_report["id"]]
    assert sales_listing.json()["total"] == 1
    _assert_masked(sales_listing.json()["items"][0])
    sales_detail = client.get(f"{ORDERS}/{own_report['id']}?scope=sales", headers=ORIGIN)
    assert sales_detail.status_code == 200, sales_detail.text
    _assert_masked(sales_detail.json())
    assert PII_NAME not in sales_detail.text and PII_PHONE not in sales_detail.text
    _assert_denied(client.get(f"{ORDERS}/{own_follow['id']}?scope=sales", headers=ORIGIN))
    assert client.get(f"{ORDERS}/stats?scope=sales", headers=ORIGIN).json()["total"] == 1

    # (e) 无 scope 既有口径：非 all 的跟单范围（未分配 + 本人跟单）全量，与改前一致。
    legacy = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert legacy.status_code == 200, legacy.text
    assert legacy.json()["total"] == 2
    assert {item["id"] for item in legacy.json()["items"]} == {unassigned["id"], own_follow["id"]}
    assert client.get(f"{ORDERS}/{other_follow['id']}", headers=ORIGIN).status_code == 403
    _assert_full(client.get(f"{ORDERS}/{own_follow['id']}", headers=ORIGIN).json())


def test_operations_ops_scope_only_unassigned_and_own(client, order_env, db: Session) -> None:
    """(c) operations 用户 scope=ops 仅未分配 + 本人跟单。"""
    _add_role(
        db,
        role_id=80,
        code="operations",
        permissions=OPERATIONS_DEFAULTS,
        data_scope="all_orders",
    )
    _add_user(db, user_id=80, account="ops_scope", role_ids=(80,))

    unassigned = _create_order(client)
    own_follow = _create_order(client)
    _dispatch(client, own_follow["id"], order_env, follow_up_id=80)
    other_follow = _create_order(client)
    _dispatch(client, other_follow["id"], order_env, follow_up_id=1)

    _login(client, "ops_scope", PASSWORD)
    listing = client.get(f"{ORDERS}?scope=ops&page_size=100", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    payload = listing.json()
    assert payload["total"] == 2
    by_id = {item["id"]: item for item in payload["items"]}
    assert set(by_id) == {unassigned["id"], own_follow["id"]}
    _assert_full(by_id[unassigned["id"]])
    _assert_full(by_id[own_follow["id"]])

    stats = client.get(f"{ORDERS}/stats?scope=ops", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    body = stats.json()
    assert body["total"] == 2
    assert body["sales_total"] == 2
    assert body["phase_counts"]["dispatch"] == 1
    assert body["phase_counts"]["sign"] == 1
    assert body["owners"] == [{"id": 80, "name": "范围测试用户80"}]

    _assert_full(client.get(f"{ORDERS}/{unassigned['id']}?scope=ops", headers=ORIGIN).json())
    _assert_full(client.get(f"{ORDERS}/{own_follow['id']}?scope=ops", headers=ORIGIN).json())
    _assert_denied(client.get(f"{ORDERS}/{other_follow['id']}?scope=ops", headers=ORIGIN))

    # 既有 scope=all 仍按管理员/财务限制。
    denied_all = client.get(f"{ORDERS}?scope=all", headers=ORIGIN)
    assert denied_all.status_code == 403
    assert denied_all.json()["code"] == 40301

    # (e) 无 scope 口径不变：未分配 + 本人；他人单 403；统计同口径。
    legacy = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert legacy.status_code == 200, legacy.text
    assert legacy.json()["total"] == 2
    assert {item["id"] for item in legacy.json()["items"]} == {unassigned["id"], own_follow["id"]}
    _assert_full(client.get(f"{ORDERS}/{own_follow['id']}", headers=ORIGIN).json())
    _assert_denied(client.get(f"{ORDERS}/{other_follow['id']}", headers=ORIGIN))
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["total"] == 2


def test_admin_and_finance_ops_scope_see_all(client, order_env, db: Session) -> None:
    """(d) admin / finance scope=ops 全量（列表、统计、详情均明文）。"""
    unassigned = _create_order(client)
    assigned_admin = _create_order(client)
    _dispatch(client, assigned_admin["id"], order_env, follow_up_id=1)
    assigned_sales = _create_order(client)
    _dispatch(client, assigned_sales["id"], order_env, follow_up_id=2)

    # 管理员：scope=ops 全量明文。
    listing = client.get(f"{ORDERS}?scope=ops&page_size=100", headers=ORIGIN)
    assert listing.status_code == 200, listing.text
    assert listing.json()["total"] == 3
    assert {item["id"] for item in listing.json()["items"]} == {
        unassigned["id"],
        assigned_admin["id"],
        assigned_sales["id"],
    }
    for item in listing.json()["items"]:
        _assert_full(item)
    stats = client.get(f"{ORDERS}/stats?scope=ops", headers=ORIGIN)
    assert stats.status_code == 200, stats.text
    assert stats.json()["total"] == 3
    assert stats.json()["phase_counts"]["dispatch"] == 1
    assert stats.json()["phase_counts"]["sign"] == 2
    for order in (unassigned, assigned_admin, assigned_sales):
        detail = client.get(f"{ORDERS}/{order['id']}?scope=ops", headers=ORIGIN)
        assert detail.status_code == 200, detail.text
        _assert_full(detail.json())

    # 财务：can_view_all_orders → scope=ops 同样全量，不走脱敏。
    _add_role(
        db,
        role_id=82,
        code="finance",
        permissions=FINANCE_DEFAULTS,
        data_scope="finance",
    )
    _add_user(db, user_id=82, account="finance_scope", role_ids=(82,))
    _login(client, "finance_scope", PASSWORD)
    finance_listing = client.get(f"{ORDERS}?scope=ops&page_size=100", headers=ORIGIN)
    assert finance_listing.status_code == 200, finance_listing.text
    assert finance_listing.json()["total"] == 3
    for item in finance_listing.json()["items"]:
        _assert_full(item)
    finance_stats = client.get(f"{ORDERS}/stats?scope=ops", headers=ORIGIN)
    assert finance_stats.status_code == 200, finance_stats.text
    assert finance_stats.json()["total"] == 3
    finance_detail = client.get(f"{ORDERS}/{assigned_sales['id']}?scope=ops", headers=ORIGIN)
    assert finance_detail.status_code == 200, finance_detail.text
    _assert_full(finance_detail.json())


def test_scope_none_behavior_unchanged_for_each_identity(client, order_env, db: Session) -> None:
    """(e) 不传 scope 时：销售仅本人脱敏、跟单未分配 + 本人、管理员全量，与改前一致。"""
    _grant(db, 2, SALES_DEFAULTS)
    _add_role(
        db,
        role_id=80,
        code="operations",
        permissions=OPERATIONS_DEFAULTS,
        data_scope="all_orders",
    )
    _add_user(db, user_id=80, account="ops_scope", role_ids=(80,))
    store, agent = _store_with_agent(db, 2, "无范围销售门店", "无范围销售经纪人")

    unassigned = _create_order(client)
    assigned_ops = _create_order(client)
    _dispatch(client, assigned_ops["id"], order_env, follow_up_id=80)
    assigned_admin = _create_order(client)
    _dispatch(client, assigned_admin["id"], order_env, follow_up_id=1)
    _login(client, "viewer", SALES_PASSWORD)
    sales_own = _create_order(client, store_id=store.id, agent_id=agent.id)
    _login(client)
    _dispatch(client, sales_own["id"], order_env, follow_up_id=1)

    # 管理员：全量明文。
    admin_listing = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert admin_listing.status_code == 200, admin_listing.text
    assert admin_listing.json()["total"] == 4
    for item in admin_listing.json()["items"]:
        _assert_full(item)
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["total"] == 4

    # 跟单（operations）：未分配 + 本人；他人跟单 403。
    _login(client, "ops_scope", PASSWORD)
    ops_listing = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert ops_listing.status_code == 200, ops_listing.text
    assert ops_listing.json()["total"] == 2
    assert {item["id"] for item in ops_listing.json()["items"]} == {
        unassigned["id"],
        assigned_ops["id"],
    }
    _assert_full(client.get(f"{ORDERS}/{assigned_ops['id']}", headers=ORIGIN).json())
    _assert_denied(client.get(f"{ORDERS}/{assigned_admin['id']}", headers=ORIGIN))
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["total"] == 2

    # 纯销售（真实默认自带 case.view）：仅本人、脱敏；未分配/他人单 403。
    _login(client, "viewer", SALES_PASSWORD)
    sales_listing = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert sales_listing.status_code == 200, sales_listing.text
    assert sales_listing.json()["total"] == 1
    assert [item["id"] for item in sales_listing.json()["items"]] == [sales_own["id"]]
    _assert_masked(sales_listing.json()["items"][0])
    _assert_masked(client.get(f"{ORDERS}/{sales_own['id']}", headers=ORIGIN).json())
    _assert_denied(client.get(f"{ORDERS}/{unassigned['id']}", headers=ORIGIN))
    _assert_denied(client.get(f"{ORDERS}/{assigned_ops['id']}", headers=ORIGIN))
    assert client.get(f"{ORDERS}/stats", headers=ORIGIN).json()["total"] == 1


def test_ops_scope_requires_follow_up_identity_beyond_case_view(
    client, order_env, db: Session
) -> None:
    """仅持 order.case.view 的自定义角色不是跟单身份：scope=ops 一律 403，无 scope 不变。"""
    _add_role(db, role_id=83, code="ops_scope_case_view_only", permissions=("order.case.view",))
    _add_user(db, user_id=83, account="case_view_only", role_ids=(83,))
    order = _create_order(client)  # 未分配单

    _login(client, "case_view_only", PASSWORD)
    _assert_denied(client.get(f"{ORDERS}?scope=ops", headers=ORIGIN))
    _assert_denied(client.get(f"{ORDERS}/stats?scope=ops", headers=ORIGIN))
    _assert_denied(client.get(f"{ORDERS}/{order['id']}?scope=ops", headers=ORIGIN))

    # 既有无 scope 口径不变：case.view 仍可看未分配 + 本人跟单（全量）。
    legacy = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert legacy.status_code == 200, legacy.text
    assert [item["id"] for item in legacy.json()["items"]] == [order["id"]]
    legacy_detail = client.get(f"{ORDERS}/{order['id']}", headers=ORIGIN)
    assert legacy_detail.status_code == 200, legacy_detail.text
    _assert_full(legacy_detail.json())
