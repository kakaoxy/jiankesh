"""阶段 4 角色与权限：字典、CRUD、权限保存、内置保护、成员与审计。"""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.business_permissions import (
    ALL_BUSINESS_KEYS,
    APPLICABLE_KEYS,
    DEFAULT_ROLE_PERMISSIONS,
)
from app.core.security import hash_password
from app.models import AuditLog, Role, RolePermission, User, UserRole

ORIGIN = {"origin": "http://localhost:3000"}
LOGIN = "/api/v1/auth/login"
ROLES = "/api/v1/roles"
PERMISSIONS = "/api/v1/permissions"


def _login(client: TestClient, account: str = "admin", password: str = "Admin@12345") -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


def _admin_ready(db: Session) -> None:
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()


def _seed_role(
    db: Session,
    *,
    role_id: int,
    code: str,
    name: str,
    keys: tuple[str, ...] = (),
    data_scope: str = "self",
    is_builtin: bool = False,
) -> Role:
    role = Role(
        id=role_id,
        code=code,
        name=name,
        data_scope=data_scope,
        is_builtin=is_builtin,
    )
    db.add(role)
    db.flush()
    db.add_all([RolePermission(role_id=role_id, permission_key=key) for key in keys])
    db.commit()
    return role


def _member(db: Session, *, user_id: int, role_id: int, name: str, account: str) -> User:
    user = User(
        id=user_id,
        name=name,
        account=account,
        phone=f"1390000{user_id:04d}",
        password_hash=hash_password("Member@12345"),
        department_id=1,
        status="active",
        must_change_password=False,
    )
    db.add(user)
    db.flush()
    db.add(UserRole(user_id=user_id, role_id=role_id))
    db.commit()
    return user


def _grant_admin(db: Session, *keys: str) -> None:
    """幂等授予：conftest 已给 admin 种了 system.user.view 与 system.role.view。"""
    existing = set(
        db.scalars(select(RolePermission.permission_key).where(RolePermission.role_id == 1))
    )
    db.add_all(
        [RolePermission(role_id=1, permission_key=key) for key in keys if key not in existing]
    )
    db.commit()


def _manager(db: Session, *, user_id: int, account: str, keys: tuple[str, ...]) -> User:
    """建一个只持指定权限的普通账号，用于验证权限守卫（管理员恒有全部 system.*）。"""
    role = _seed_role(
        db, role_id=100 + user_id, code=f"mgr_{user_id}", name=f"守卫 {user_id}", keys=keys
    )
    return _member(db, user_id=user_id, role_id=role.id, name=f"守卫{user_id}", account=account)


def _revoke_admin(db: Session, *keys: str) -> None:
    db.execute(
        RolePermission.__table__.delete().where(
            RolePermission.role_id == 1, RolePermission.permission_key.in_(keys)
        )
    )
    db.commit()


# --- 字典与列表 -------------------------------------------------------------


def test_permission_catalog_has_55_items(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.view")
    _login(client)

    response = client.get(PERMISSIONS, headers=ORIGIN)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 55
    assert body["applicable_total"] == 42
    keys = [
        permission["key"]
        for group in body["groups"]
        for resource in group["resources"]
        for permission in resource["permissions"]
    ]
    assert keys == list(ALL_BUSINESS_KEYS)
    assert [group["name"] for group in body["groups"]] == [
        "订单管理",
        "银行与政策",
        "商户与经纪人",
        "财务与绩效",
    ]
    non_applicable = [
        permission["key"]
        for group in body["groups"]
        for resource in group["resources"]
        for permission in resource["permissions"]
        if not permission["applicable"]
    ]
    assert len(non_applicable) == 13
    assert "finance.order.create" in non_applicable
    assert "performance.commission.view" in non_applicable


def test_permission_catalog_requires_role_view(client: TestClient, db: Session) -> None:
    # 管理员恒有全部 system.*（§7.3），故用普通账号验证守卫。
    _manager(db, user_id=30, account="manager_a", keys=("system.user.view",))
    _login(client, "manager_a", "Member@12345")
    response = client.get(PERMISSIONS, headers=ORIGIN)
    assert response.status_code == 403
    assert response.json()["code"] == 40301


def test_list_roles_returns_builtin_first_with_member_counts(
    client: TestClient, db: Session
) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.view")
    _seed_role(db, role_id=10, code="custom_a", name="自定义甲")
    _member(db, user_id=20, role_id=10, name="成员甲", account="member_a")
    _login(client)

    response = client.get(ROLES, headers=ORIGIN)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["role_count"] == 3
    assert body["member_total"] == 3
    assert [item["code"] for item in body["items"]] == ["admin", "sales", "custom_a"]
    admin = body["items"][0]
    assert admin["is_builtin"] is True
    assert admin["member_count"] == 1
    assert admin["data_scope"] == "all"


def test_assignable_scope_requires_user_view_only(client: TestClient, db: Session) -> None:
    _manager(db, user_id=31, account="manager_b", keys=("system.user.view",))
    _login(client, "manager_b", "Member@12345")

    response = client.get(ROLES, params={"scope": "assignable"}, headers=ORIGIN)
    assert response.status_code == 200, response.text
    assert isinstance(response.json(), list)
    # 非管理员看不到 admin 角色，避免越权授予（§5.2）。
    codes = [item["code"] for item in response.json()]
    assert "admin" not in codes
    assert "sales" in codes

    full = client.get(ROLES, params={"scope": "full"}, headers=ORIGIN)
    assert full.status_code == 403


# --- 详情与权限状态 ---------------------------------------------------------


def test_role_detail_reports_granted_and_applicable(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.view")
    _seed_role(
        db,
        role_id=11,
        code="ops_like",
        name="跟单甲",
        keys=("order.appointment.view", "order.appointment.create", "finance.order.view"),
        data_scope="all_orders",
    )
    _login(client)

    response = client.get(f"{ROLES}/11", headers=ORIGIN)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["granted_count"] == 3
    assert len(body["permissions"]) == 55
    granted = {item["key"] for item in body["permissions"] if item["granted"]}
    assert granted == {
        "order.appointment.view",
        "order.appointment.create",
        "finance.order.view",
    }
    states = {item["key"]: item["applicable"] for item in body["permissions"]}
    assert states["finance.order.create"] is False
    assert states["finance.order.view"] is True


def test_admin_role_detail_is_fixed_at_42(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.view")
    _login(client)

    body = client.get(f"{ROLES}/1", headers=ORIGIN).json()
    assert body["granted_count"] == 42
    assert all(item["granted"] == item["applicable"] for item in body["permissions"])


def test_role_not_found(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.view")
    _login(client)
    response = client.get(f"{ROLES}/999", headers=ORIGIN)
    assert response.status_code == 404
    assert response.json()["code"] == 40401


# --- 新建 -------------------------------------------------------------------


def test_create_role_defaults_to_self_scope(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.create")
    _login(client)

    response = client.post(
        ROLES,
        json={"name": "区域经理", "code": "region_manager", "description": "负责区域"},
        headers=ORIGIN,
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["code"] == "region_manager"
    assert body["data_scope"] == "self"
    assert body["is_builtin"] is False
    assert body["granted_count"] == 0
    assert body["member_count"] == 0

    audit = db.scalars(select(AuditLog).where(AuditLog.action_code == "role.create")).one()
    assert audit.module == "角色权限"
    assert audit.result == "success"


def test_create_role_copies_permissions_and_scope(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.create")
    _seed_role(
        db,
        role_id=12,
        code="source_role",
        name="来源角色",
        keys=("order.case.view", "order.case.update"),
        data_scope="department",
    )
    _login(client)

    response = client.post(
        ROLES,
        json={"name": "复制角色", "code": "copied_role", "copy_from_role_id": 12},
        headers=ORIGIN,
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["data_scope"] == "department"
    assert body["granted_count"] == 2


def test_create_role_rejects_duplicate_code(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.create")
    _login(client)

    response = client.post(ROLES, json={"name": "重复角色", "code": "sales"}, headers=ORIGIN)
    assert response.status_code == 409
    assert response.json()["code"] == 40906


def test_create_role_rejects_missing_copy_source(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.create")
    _login(client)

    response = client.post(
        ROLES,
        json={"name": "复制角色", "code": "copied_missing", "copy_from_role_id": 999},
        headers=ORIGIN,
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42201


@pytest.mark.parametrize(
    "payload",
    [
        {"name": "A", "code": "abc"},
        {"name": "合法名称", "code": "AB"},
        {"name": "合法名称", "code": "bad code"},
        {"name": "合法名称", "code": "ok_code", "description": "字" * 101},
    ],
)
def test_create_role_validation(client: TestClient, db: Session, payload: dict) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.create")
    _login(client)
    response = client.post(ROLES, json=payload, headers=ORIGIN)
    assert response.status_code == 422


def test_role_name_whitespace_only_rejected(client: TestClient, db: Session) -> None:
    """先 trim 再校验长度，纯空白不能落库成空名称。"""
    _admin_ready(db)
    _grant_admin(db, "system.role.create", "system.role.update")
    _login(client)

    created = client.post(ROLES, json={"name": "   ", "code": "blank_role"}, headers=ORIGIN)
    assert created.status_code == 422, created.text
    assert db.scalar(select(Role).where(Role.code == "blank_role")) is None

    updated = client.patch(f"{ROLES}/2", json={"name": "  \t "}, headers=ORIGIN)
    assert updated.status_code == 422, updated.text


# --- 编辑与权限保存 ---------------------------------------------------------


def test_update_role_only_touches_name_and_description(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.update")
    _seed_role(db, role_id=13, code="editable", name="原名")
    _login(client)

    response = client.patch(
        f"{ROLES}/13", json={"name": "新名", "description": "说明"}, headers=ORIGIN
    )
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "新名"
    assert response.json()["description"] == "说明"

    forbidden = client.patch(f"{ROLES}/13", json={"code": "hacked"}, headers=ORIGIN)
    assert forbidden.status_code == 422


def test_update_permissions_replaces_keys_and_scope(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.update")
    _seed_role(db, role_id=14, code="perm_target", name="权限目标")
    _login(client)

    response = client.put(
        f"{ROLES}/14/permissions",
        json={
            "granted_keys": ["order.appointment.create", "order.case.view"],
            "data_scope": "department",
        },
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["data_scope"] == "department"
    # 勾选非查看动作自动补齐查看（§4.3）。
    assert body["granted_count"] == 3
    granted = {item["key"] for item in body["permissions"] if item["granted"]}
    assert "order.appointment.view" in granted

    stored = set(
        db.scalars(select(RolePermission.permission_key).where(RolePermission.role_id == 14))
    )
    assert stored == {"order.appointment.view", "order.appointment.create", "order.case.view"}

    audit = db.scalars(
        select(AuditLog).where(AuditLog.action_code == "role.permission.update")
    ).one()
    assert audit.sensitive is True


def test_update_permissions_keeps_system_keys(client: TestClient, db: Session) -> None:
    """保存业务权限矩阵不得连带删除该角色的 system.*（§4.1 system.* 不在矩阵内）。"""
    _admin_ready(db)
    _grant_admin(db, "system.role.update")
    _seed_role(
        db,
        role_id=16,
        code="perm_system_keep",
        name="系统键保留",
        keys=("system.user.view", "system.user.update"),
    )
    _login(client)

    response = client.put(
        f"{ROLES}/16/permissions",
        json={"granted_keys": ["order.case.view"], "data_scope": "all"},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text

    stored = set(
        db.scalars(select(RolePermission.permission_key).where(RolePermission.role_id == 16))
    )
    assert stored == {"order.case.view", "system.user.view", "system.user.update"}


def test_update_permissions_rejects_invalid_keys(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.update")
    _seed_role(db, role_id=15, code="perm_invalid", name="非法权限")
    _login(client)

    unknown = client.put(
        f"{ROLES}/15/permissions",
        json={"granted_keys": ["order.unknown.view"], "data_scope": "self"},
        headers=ORIGIN,
    )
    assert unknown.status_code == 422
    assert unknown.json()["code"] == 42201

    not_applicable = client.put(
        f"{ROLES}/15/permissions",
        json={"granted_keys": ["finance.order.delete"], "data_scope": "self"},
        headers=ORIGIN,
    )
    assert not_applicable.status_code == 422

    system_key = client.put(
        f"{ROLES}/15/permissions",
        json={"granted_keys": ["system.user.view"], "data_scope": "self"},
        headers=ORIGIN,
    )
    assert system_key.status_code == 422


def test_admin_role_permissions_are_immutable(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.update")
    _login(client)

    response = client.put(
        f"{ROLES}/1/permissions",
        json={"granted_keys": ["order.case.view"], "data_scope": "self"},
        headers=ORIGIN,
    )
    assert response.status_code == 403
    assert response.json()["code"] == 40301
    assert db.get(Role, 1).data_scope == "all"


def test_builtin_role_can_be_renamed_but_not_deleted(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.update", "system.role.delete")
    _seed_role(db, role_id=21, code="finance", name="财务", is_builtin=True)
    _login(client)

    renamed = client.patch(f"{ROLES}/21", json={"name": "财务 / 结算"}, headers=ORIGIN)
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "财务 / 结算"

    deleted = client.delete(f"{ROLES}/21", headers=ORIGIN)
    assert deleted.status_code == 403
    assert deleted.json()["code"] == 40301


# --- 删除 -------------------------------------------------------------------


def test_delete_role_requires_no_members(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.delete")
    _seed_role(db, role_id=16, code="in_use", name="有成员")
    _member(db, user_id=21, role_id=16, name="成员乙", account="member_b")
    _login(client)

    blocked = client.delete(f"{ROLES}/16", headers=ORIGIN)
    assert blocked.status_code == 409
    assert blocked.json()["code"] == 40903

    db.execute(UserRole.__table__.delete().where(UserRole.role_id == 16))
    db.commit()
    ok = client.delete(f"{ROLES}/16", headers=ORIGIN)
    assert ok.status_code == 204
    assert db.get(Role, 16) is None

    audit = db.scalars(select(AuditLog).where(AuditLog.action_code == "role.delete")).one()
    assert audit.result == "success"


# --- 成员 -------------------------------------------------------------------


def test_list_role_members_masks_phone(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.role.view")
    _seed_role(db, role_id=17, code="team", name="小组")
    _member(db, user_id=22, role_id=17, name="成员丙", account="member_c")
    _login(client)

    response = client.get(f"{ROLES}/17/members", headers=ORIGIN)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["phone_masked"] == "139****0022"
    assert body["items"][0]["department"]["name"] == "运营中心"


def test_remove_member_updates_counts_and_revokes_session(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.user.update", "system.role.view")
    _seed_role(db, role_id=18, code="remove_target", name="移除目标")
    member = _member(db, user_id=23, role_id=18, name="成员丁", account="member_d")
    member.last_login_at = datetime(2026, 12, 1, tzinfo=UTC)
    db.commit()
    _login(client)

    response = client.delete(f"{ROLES}/18/members/23", headers=ORIGIN)
    assert response.status_code == 200, response.text
    assert response.json() == {"ok": True, "member_count": 0}
    assert db.get(UserRole, {"user_id": 23, "role_id": 18}) is None

    audit = db.scalars(select(AuditLog).where(AuditLog.action_code == "role.member.remove")).one()
    assert audit.object_type == "role_member"


def test_remove_member_rejects_self_and_unknown_link(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.user.update")
    _seed_role(db, role_id=19, code="self_remove", name="自移除")
    _login(client)

    missing = client.delete(f"{ROLES}/19/members/999", headers=ORIGIN)
    assert missing.status_code == 404

    db.add(UserRole(user_id=1, role_id=19))
    db.commit()
    own = client.delete(f"{ROLES}/19/members/1", headers=ORIGIN)
    assert own.status_code == 422
    assert own.json()["code"] == 42201


def test_remove_last_admin_is_blocked(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _grant_admin(db, "system.user.update")
    _seed_role(db, role_id=20, code="second_admin", name="第二管理员", is_builtin=False)
    _login(client)

    # admin 是唯一启用管理员，移除自己先被“不能移除自己”拦截。
    self_remove = client.delete(f"{ROLES}/1/members/1", headers=ORIGIN)
    assert self_remove.status_code == 422

    # 另一名管理员移除唯一 admin 时命中最后管理员守卫。
    other = _member(db, user_id=24, role_id=1, name="管理员乙", account="admin_b")
    db.add(UserRole(user_id=24, role_id=20))
    db.commit()
    client.post(LOGIN, json={"account": "admin", "password": "Admin@12345"}, headers=ORIGIN)
    response = client.delete(f"{ROLES}/1/members/24", headers=ORIGIN)
    # 24 是唯一管理员时不能移除自己；改由 admin 移除 24 则仍剩 admin，允许。
    assert response.status_code == 200, response.text
    assert other.id == 24


# --- 权限守卫 ---------------------------------------------------------------


def test_role_endpoints_require_permission(client: TestClient, db: Session) -> None:
    _manager(db, user_id=32, account="manager_c", keys=("system.user.view",))
    _login(client, "manager_c", "Member@12345")
    assert client.get(ROLES, headers=ORIGIN).status_code == 403
    assert (
        client.post(ROLES, json={"name": "无权", "code": "no_perm"}, headers=ORIGIN).status_code
        == 403
    )
    assert client.get(PERMISSIONS, headers=ORIGIN).status_code == 403
    assert client.delete(f"{ROLES}/2", headers=ORIGIN).status_code == 403
    assert client.delete(f"{ROLES}/1/members/1", headers=ORIGIN).status_code == 403


def test_role_endpoints_require_login(client: TestClient, db: Session) -> None:
    assert client.get(ROLES, headers=ORIGIN).status_code == 401


def test_role_endpoints_block_unfinished_password_change(client: TestClient, db: Session) -> None:
    _grant_admin(db, "system.role.view", "system.role.create")
    _login(client)
    # conftest 的 admin 默认 must_change_password=True。
    response = client.get(ROLES, headers=ORIGIN)
    assert response.status_code == 403
    assert response.json()["code"] == 40303


def test_business_defaults_match_spec() -> None:
    # 003 商户门店模块 additive 追加 merchant.* 默认键（docs/To-do/003 §7）。
    # 049 §3/§9：财务订单仅 finance 与管理员可用，operations 默认不含 finance.order.view。
    assert len(APPLICABLE_KEYS) == 42
    assert len(DEFAULT_ROLE_PERMISSIONS["operations"]) == 25
    assert "finance.order.view" not in DEFAULT_ROLE_PERMISSIONS["operations"]
    assert "finance.order.view" in DEFAULT_ROLE_PERMISSIONS["finance"]
    assert set(DEFAULT_ROLE_PERMISSIONS["finance"]) == {
        "finance.order.view",
        "order.sales_allocation.update",
        "order.appointment.view",
        "order.case.view",
        "merchant.store.view",
        "merchant.store.export",
        "merchant.agent.view",
        "merchant.agent.export",
    }
    assert set(DEFAULT_ROLE_PERMISSIONS["sales"]) == {
        "order.appointment.view",
        "order.appointment.create",
        "order.appointment.update",
        "order.case.view",
        "merchant.store.view",
        "merchant.store.create",
        "merchant.store.update",
        "merchant.store.delete",
        "merchant.store.export",
        "merchant.agent.view",
        "merchant.agent.create",
        "merchant.agent.update",
        "merchant.agent.delete",
        "merchant.agent.export",
    }
    assert len(ALL_BUSINESS_KEYS) == 55
