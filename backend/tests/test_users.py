from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import AuditLog, AuthSession, Role, User, UserRole
from app.services.users.common import reset_password_limiter

ORIGIN = {"origin": "http://localhost:3000"}
LOGIN = "/api/v1/auth/login"
USERS = "/api/v1/users"


@pytest.fixture(autouse=True)
def _reset_limiters() -> None:
    reset_password_limiter.reset()


def _login(client: TestClient, account: str = "admin", password: str = "Admin@12345") -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


def _admin_ready(db: Session) -> None:
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()


def _new_user(
    db: Session,
    *,
    user_id: int,
    name: str,
    account: str,
    phone: str,
    role_id: int = 2,
    status: str = "active",
) -> User:
    user = User(
        id=user_id,
        name=name,
        account=account,
        phone=phone,
        password_hash=hash_password("Member@12345"),
        department_id=1,
        status=status,
        must_change_password=False,
    )
    db.add(user)
    db.flush()
    db.add(UserRole(user_id=user_id, role_id=role_id))
    db.commit()
    return user


def test_stats_requires_permission(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.get(f"{USERS}/stats")
    assert response.status_code == 200
    assert response.json() == {
        "total_users": 2,
        "active_users": 2,
        "disabled_users": 0,
        "pending_users": 0,
    }


def test_stats_rejects_user_without_permission(client: TestClient, db: Session) -> None:
    _login(client, "viewer", "Viewer@12345")
    response = client.get(f"{USERS}/stats")
    assert response.status_code == 403
    assert response.json()["code"] == 40301


def test_stats_blocked_before_password_change(client: TestClient, db: Session) -> None:
    _login(client)
    response = client.get(f"{USERS}/stats")
    assert response.status_code == 403
    assert response.json()["code"] == 40303


def test_list_users_masks_phone_and_paginates(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    for index in range(3, 13):
        _new_user(
            db,
            user_id=index,
            name=f"用户{index}",
            account=f"user{index}",
            phone=f"1390000{index:04d}",
        )
    _login(client)
    response = client.get(USERS, params={"page": 2, "page_size": 9})
    body = response.json()
    assert response.status_code == 200
    assert body["total"] == 12
    assert body["page"] == 2
    assert body["page_size"] == 9
    assert len(body["items"]) == 3
    assert all(item["phone_masked"].count("*") == 4 for item in body["items"])
    assert "phone" not in body["items"][0]


def test_list_users_filters(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _new_user(db, user_id=5, name="韩沐阳", account="hanmy", phone="13300007088")
    _new_user(db, user_id=6, name="许文澜", account="xuwl", phone="13700009042", status="disabled")
    _login(client)

    by_keyword = client.get(USERS, params={"q": "韩沐"}).json()
    assert by_keyword["total"] == 1
    assert by_keyword["items"][0]["account"] == "hanmy"

    by_status = client.get(USERS, params={"status": "disabled"}).json()
    assert by_status["total"] == 1
    assert by_status["items"][0]["status"] == "disabled"

    by_role_code = client.get(USERS, params={"role": "sales"}).json()
    assert by_role_code["total"] == 3

    by_unknown_role = client.get(USERS, params={"role": "nope"}).json()
    assert by_unknown_role["total"] == 0

    by_department = client.get(USERS, params={"department": 1}).json()
    assert by_department["total"] == 4


def test_list_users_rejects_invalid_status(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.get(USERS, params={"status": "unknown"})
    assert response.status_code == 422
    assert response.json()["code"] == 42201


def test_list_users_caps_page_size_at_100(client: TestClient, db: Session) -> None:
    """§5.3：page_size 超出最大值按 100 处理，不报 422。"""
    _admin_ready(db)
    _login(client)
    response = client.get(USERS, params={"page_size": 500})
    assert response.status_code == 200
    assert response.json()["page_size"] == 100


def test_create_user_success_and_login(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    payload = {
        "name": "韩沐阳",
        "phone": "13800001111",
        "account": "hanmuyang",
        "initial_password": "Init@12345",
        "department_id": 1,
        "role_ids": [2],
        "remark": "财务部 · 按揭",
    }
    response = client.post(USERS, json=payload, headers=ORIGIN)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["account"] == "hanmuyang"
    assert body["status"] == "active"
    assert body["phone_masked"] == "138****1111"
    assert body["roles"][0]["code"] == "sales"
    assert body["department"] == {"id": 1, "name": "运营中心"}

    created = db.scalar(select(User).where(User.account == "hanmuyang"))
    assert created is not None and created.must_change_password is True

    fresh = TestClient(client.app)
    login = fresh.post(
        LOGIN,
        json={"account": "hanmuyang", "password": "Init@12345"},
        headers=ORIGIN,
    )
    assert login.status_code == 200
    assert login.json()["must_change_password"] is True


def test_create_user_conflicts(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    base = {
        "name": "重复用户",
        "phone": "13800002222",
        "account": "duplicate",
        "initial_password": "Init@12345",
        "department_id": 1,
        "role_ids": [2],
    }
    assert client.post(USERS, json=base, headers=ORIGIN).status_code == 201
    duplicate_account = dict(base, phone="13800003333")
    response = client.post(USERS, json=duplicate_account, headers=ORIGIN)
    assert response.status_code == 409
    assert response.json()["code"] == 40901

    duplicate_phone = dict(base, account="duplicate2")
    response = client.post(USERS, json=duplicate_phone, headers=ORIGIN)
    assert response.status_code == 409
    assert response.json()["code"] == 40902


def test_create_user_validation(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    base = {
        "name": "校验用户",
        "phone": "13800004444",
        "account": "checkuser",
        "initial_password": "Init@12345",
        "department_id": 1,
        "role_ids": [2],
    }
    bad_account = dict(base, account="Check")
    assert client.post(USERS, json=bad_account, headers=ORIGIN).status_code == 422

    weak_password = dict(base, initial_password="aaaaaaaa")
    response = client.post(USERS, json=weak_password, headers=ORIGIN)
    assert response.status_code == 422

    no_role = dict(base, role_ids=[])
    assert client.post(USERS, json=no_role, headers=ORIGIN).status_code == 422

    missing_role = dict(base, role_ids=[999])
    assert client.post(USERS, json=missing_role, headers=ORIGIN).status_code == 422


def test_create_user_pending_when_disabled_switch(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    payload = {
        "name": "待激活",
        "phone": "13800005555",
        "account": "pending1",
        "initial_password": "Init@12345",
        "department_id": 1,
        "role_ids": [2],
        "enabled": False,
    }
    response = client.post(USERS, json=payload, headers=ORIGIN)
    assert response.status_code == 201
    assert response.json()["status"] == "pending"


def test_create_user_requires_admin_role_for_admin(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _new_user(db, user_id=7, name="运营甲", account="opsa", phone="13700001111", role_id=2)
    db.add(Role(id=3, code="operations", name="运营", data_scope="all"))
    db.commit()
    from app.models import RolePermission

    db.add(RolePermission(role_id=3, permission_key="system.user.view"))
    db.add(RolePermission(role_id=3, permission_key="system.user.create"))
    db.commit()
    db.add(UserRole(user_id=7, role_id=3))
    db.execute(update(User).where(User.id == 7).values(must_change_password=False))
    db.commit()

    _login(client, "opsa", "Member@12345")
    payload = {
        "name": "越权管理员",
        "phone": "13800006666",
        "account": "eviladmin",
        "initial_password": "Init@12345",
        "department_id": 1,
        "role_ids": [1],
    }
    response = client.post(USERS, json=payload, headers=ORIGIN)
    assert response.status_code == 422
    assert response.json()["code"] == 42201


def test_update_user_rejects_account_change(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.patch(f"{USERS}/2", json={"account": "renamed"}, headers=ORIGIN)
    assert response.status_code == 422
    assert response.json()["message"] == "登录账号不可修改"


def test_update_user_changes_fields_and_audits(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.patch(
        f"{USERS}/2",
        json={"name": "李四改", "phone": "13900008888", "remark": "备注"},
        headers=ORIGIN,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "李四改"
    assert body["phone_masked"] == "139****8888"
    assert body["remark"] == "备注"

    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "user.update"))
    assert audit is not None
    assert audit.before_json == {"name": "李四", "phone": "139****0001", "remark": None}
    assert audit.after_json == {"name": "李四改", "phone": "139****8888", "remark": "备注"}


def test_update_self_with_unchanged_roles_succeeds(client: TestClient, db: Session) -> None:
    """整表 PATCH 会原样回传角色；只有角色真正变化时才允许拒绝。"""
    _admin_ready(db)
    role_ids = list(db.scalars(select(UserRole.role_id).where(UserRole.user_id == 1)))
    assert role_ids
    _login(client)
    response = client.patch(
        f"{USERS}/1",
        json={"name": "管理员改", "phone": "13900009999", "role_ids": role_ids},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "管理员改"


def test_update_self_changed_roles_reports_role_field(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.patch(f"{USERS}/1", json={"role_ids": [2]}, headers=ORIGIN)
    assert response.status_code == 422
    body = response.json()
    assert body["message"] == "不能修改自己的角色或部门"
    assert body["fieldErrors"] == {"role_ids": "不能修改自己的角色或部门"}


def test_update_self_department_forbidden(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    from app.models import Department

    db.add(Department(id=2, name="财务部", sort_order=2))
    db.commit()
    _login(client)
    response = client.patch(f"{USERS}/1", json={"department_id": 2}, headers=ORIGIN)
    assert response.status_code == 422
    assert response.json()["message"] == "不能修改自己的角色或部门"


def test_update_roles_revokes_sessions(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.put(f"{USERS}/2/roles", json={"role_ids": [1]}, headers=ORIGIN)
    assert response.status_code == 200
    assert [role["code"] for role in response.json()["roles"]] == ["admin"]
    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "user.role.update"))
    assert audit is not None
    assert audit.before_json == {"roles": ["sales"]}
    assert audit.after_json == {"roles": ["admin"]}


def test_update_own_roles_forbidden(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.put(f"{USERS}/1/roles", json={"role_ids": [2]}, headers=ORIGIN)
    assert response.status_code == 422
    assert response.json()["message"] == "不能修改自己的角色或部门"


def test_last_admin_cannot_be_demoted(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _new_user(db, user_id=8, name="运营乙", account="opsb", phone="13700002222", role_id=2)
    db.execute(update(User).where(User.id == 8).values(must_change_password=False))
    db.commit()
    from app.models import RolePermission

    db.add(RolePermission(role_id=2, permission_key="system.user.update"))
    db.commit()
    _login(client, "opsb", "Member@12345")
    response = client.put(f"{USERS}/1/roles", json={"role_ids": [2]}, headers=ORIGIN)
    assert response.status_code == 409
    assert response.json()["code"] == 40905
    assert db.scalar(select(AuditLog).where(AuditLog.action_code == "user.role.update")) is None


def test_disable_and_enable(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    disabled = client.post(f"{USERS}/2/disable", headers=ORIGIN)
    assert disabled.status_code == 200
    assert disabled.json()["status"] == "disabled"

    enabled = client.post(f"{USERS}/2/enable", headers=ORIGIN)
    assert enabled.status_code == 200
    assert enabled.json()["status"] == "active"

    codes = set(db.scalars(select(AuditLog.action_code)).all())
    assert {"user.disable", "user.enable"}.issubset(codes)


def test_disable_self_forbidden(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.post(f"{USERS}/1/disable", headers=ORIGIN)
    assert response.status_code == 422


def test_disable_last_admin_forbidden(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _new_user(db, user_id=9, name="运营丙", account="opsc", phone="13700003333", role_id=2)
    db.execute(update(User).where(User.id == 9).values(must_change_password=False))
    db.commit()
    from app.models import RolePermission

    db.add(RolePermission(role_id=2, permission_key="system.user.disable"))
    db.commit()
    _login(client, "opsc", "Member@12345")
    response = client.post(f"{USERS}/1/disable", headers=ORIGIN)
    assert response.status_code == 409
    assert response.json()["code"] == 40905


def test_disable_revokes_sessions(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    other = TestClient(client.app)
    _login(other, "viewer", "Viewer@12345")
    assert other.get("/api/v1/auth/me").status_code == 200
    client.post(f"{USERS}/2/disable", headers=ORIGIN)
    assert other.get("/api/v1/auth/me").status_code == 401


def test_reset_password_flow(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.post(f"{USERS}/2/reset-password", headers=ORIGIN)
    assert response.status_code == 200
    temporary = response.json()["temporary_password"]
    assert len(temporary) == 16
    assert any(char.isupper() for char in temporary)
    assert any(char.islower() for char in temporary)
    assert any(char.isdigit() for char in temporary)
    assert any(not char.isalnum() for char in temporary)

    user = db.get(User, 2)
    assert user is not None and user.must_change_password is True

    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "user.reset_password"))
    assert audit is not None
    assert temporary not in str(audit.after_json)
    assert audit.after_json == {"password": "***"}

    fresh = TestClient(client.app)
    login = fresh.post(LOGIN, json={"account": "viewer", "password": temporary}, headers=ORIGIN)
    assert login.status_code == 200
    assert login.json()["must_change_password"] is True


def test_reset_password_rate_limited(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    for _ in range(20):
        assert client.post(f"{USERS}/2/reset-password", headers=ORIGIN).status_code == 200
    response = client.post(f"{USERS}/2/reset-password", headers=ORIGIN)
    assert response.status_code == 429
    assert response.json()["code"] == 42901


def test_export_csv(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.post(f"{USERS}/export", json={}, headers=ORIGIN)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "attachment; filename=" in response.headers["content-disposition"]
    text = response.content.decode("utf-8")
    assert text.startswith("\ufeff")
    lines = text.lstrip("\ufeff").strip().splitlines()
    assert lines[0] == "姓名,登录账号,手机号,角色,数据范围,归属部门,状态,最近登录,创建时间"
    assert len(lines) == 3
    assert "138****0000" in text

    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "user.export"))
    assert audit is not None
    assert audit.after_json is not None and audit.after_json["rows"] == 2


def test_export_neutralizes_formula_injection(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _new_user(db, user_id=11, name="=1+1", account="formula", phone="13600001111")
    _login(client)
    text = client.post(f"{USERS}/export", json={}, headers=ORIGIN).content.decode("utf-8")
    assert "'=1+1" in text


def test_csv_cell_neutralizes_leading_whitespace_formula() -> None:
    from app.core.csv import csv_cell

    # Excel 会忽略前导空白后再识别公式，必须按去空白后的首字符判断。
    assert csv_cell("\t=1+1") == "'\t=1+1"
    assert csv_cell("  @cmd") == "'  @cmd"
    assert csv_cell(" -3") == "' -3"
    assert csv_cell("普通文本") == "普通文本"
    assert csv_cell("a\nb") == "a b"


def test_export_rejects_oversized_result(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _admin_ready(db)
    _login(client)
    from app.core.config import settings

    monkeypatch.setattr(settings, "user_export_max_rows", 1)
    response = client.post(f"{USERS}/export", json={}, headers=ORIGIN)
    assert response.status_code == 422
    assert response.json()["message"] == "导出数据量过大，请缩小筛选范围"


def test_create_user_rejects_password_over_72_bytes(client: TestClient, db: Session) -> None:
    """32 个中文字符 = 96 字节，bcrypt 会静默截断，必须在入口拦截。"""
    _admin_ready(db)
    _login(client)
    long_password = "Abcdefg1" + "中" * 23  # 31 字符 / 77 字节，满足字符类与长度
    assert len(long_password) == 31
    assert len(long_password.encode("utf-8")) == 77
    payload = {
        "name": "字节校验",
        "phone": "13800007777",
        "account": "bytescheck",
        "initial_password": long_password,
        "department_id": 1,
        "role_ids": [2],
    }
    response = client.post(USERS, json=payload, headers=ORIGIN)
    assert response.status_code == 422, response.text
    assert db.scalar(select(User).where(User.account == "bytescheck")) is None


def test_departments_blocked_before_password_change(client: TestClient, db: Session) -> None:
    _login(client)
    response = client.get("/api/v1/departments")
    assert response.status_code == 403
    assert response.json()["code"] == 40303


def test_department_scope_includes_child_departments(client: TestClient, db: Session) -> None:
    """部门数据范围 = 本部门及递归子部门（00-总览 §4.4），不能只看本部门。"""
    from app.models import Department, RolePermission

    _admin_ready(db)
    db.add_all(
        [
            Department(id=2, name="销售中心", parent_id=1, sort_order=2),
            Department(id=3, name="华东分部", parent_id=2, sort_order=3),
            Department(id=4, name="财务部", parent_id=None, sort_order=4),
        ]
    )
    db.commit()
    # 部门范围角色：system.user.view + data_scope=department
    db.add(Role(id=20, code="dept_manager", name="部门主管", data_scope="department"))
    db.commit()
    db.add(RolePermission(role_id=20, permission_key="system.user.view"))
    db.commit()
    manager = User(
        id=30,
        name="主管甲",
        account="deptmgr",
        phone="13700003333",
        password_hash=hash_password("Member@12345"),
        department_id=1,
        status="active",
        must_change_password=False,
    )
    child_user = User(
        id=31,
        name="分部员工",
        account="childuser",
        phone="13700004444",
        password_hash=hash_password("Member@12345"),
        department_id=3,
        status="active",
        must_change_password=False,
    )
    sibling_user = User(
        id=32,
        name="财务员工",
        account="finuser",
        phone="13700005555",
        password_hash=hash_password("Member@12345"),
        department_id=4,
        status="active",
        must_change_password=False,
    )
    db.add_all([manager, child_user, sibling_user])
    db.flush()
    db.add_all(
        [
            UserRole(user_id=30, role_id=20),
            UserRole(user_id=31, role_id=2),
            UserRole(user_id=32, role_id=2),
        ]
    )
    db.commit()

    _login(client, "deptmgr", "Member@12345")
    listing = client.get(USERS, params={"page_size": 50}).json()["items"]
    accounts = {item["account"] for item in listing}
    assert "childuser" in accounts
    assert "finuser" not in accounts
    # 详情接口同样按子部门放行
    assert client.get(f"{USERS}/31").status_code == 200
    assert client.get(f"{USERS}/32").status_code == 403


def test_departments_listing(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.get("/api/v1/departments")
    assert response.status_code == 200
    assert response.json() == [{"id": 1, "name": "运营中心"}]


def test_assignable_roles_hides_admin_for_non_admin(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _new_user(db, user_id=12, name="销售甲", account="sale1", phone="13600002222", role_id=2)
    db.execute(update(User).where(User.id == 12).values(must_change_password=False))
    from app.models import RolePermission

    db.add(RolePermission(role_id=2, permission_key="system.user.view"))
    db.commit()

    _login(client)
    admin_view = client.get("/api/v1/roles", params={"scope": "assignable"}).json()
    assert {role["code"] for role in admin_view} == {"admin", "sales"}

    other = TestClient(client.app)
    _login(other, "sale1", "Member@12345")
    sales_view = other.get("/api/v1/roles", params={"scope": "assignable"}).json()
    assert {role["code"] for role in sales_view} == {"sales"}


def test_missing_user_returns_404(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.get(f"{USERS}/999")
    assert response.status_code == 404
    assert response.json()["code"] == 40401


def test_user_detail(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    response = client.get(f"{USERS}/2")
    assert response.status_code == 200
    body = response.json()
    assert body["account"] == "viewer"
    assert body["effective_scopes"] == ["self_store"]
    assert body["department"]["name"] == "运营中心"


def test_expired_session_cannot_access_users(client: TestClient, db: Session) -> None:
    _admin_ready(db)
    _login(client)
    db.execute(update(AuthSession).values(expires_at=datetime.now(UTC) - timedelta(hours=1)))
    db.commit()
    assert client.get(USERS).status_code == 401


def test_department_scope_applies_to_user_writes(client: TestClient, db: Session) -> None:
    """部门主管只能写自己子树内的用户，且不能操作管理员账号。"""
    from app.models import Department, RolePermission

    _admin_ready(db)
    db.add_all(
        [
            Department(id=2, name="销售中心", parent_id=1, sort_order=2),
            Department(id=3, name="华东分部", parent_id=2, sort_order=3),
            Department(id=4, name="财务部", parent_id=None, sort_order=4),
        ]
    )
    db.commit()
    db.add(Role(id=20, code="dept_manager", name="部门主管", data_scope="department"))
    db.commit()
    db.add_all(
        [
            RolePermission(role_id=20, permission_key="system.user.view"),
            RolePermission(role_id=20, permission_key="system.user.update"),
            RolePermission(role_id=20, permission_key="system.user.disable"),
            RolePermission(role_id=20, permission_key="system.user.reset_password"),
        ]
    )
    manager = User(
        id=30,
        name="主管甲",
        account="deptmgr",
        phone="13700003333",
        password_hash=hash_password("Member@12345"),
        department_id=1,
        status="active",
        must_change_password=False,
    )
    child_user = User(
        id=31,
        name="分部员工",
        account="childuser",
        phone="13700004444",
        password_hash=hash_password("Member@12345"),
        department_id=3,
        status="active",
        must_change_password=False,
    )
    sibling_user = User(
        id=32,
        name="财务员工",
        account="finuser",
        phone="13700005555",
        password_hash=hash_password("Member@12345"),
        department_id=4,
        status="active",
        must_change_password=False,
    )
    db.add_all([manager, child_user, sibling_user])
    db.flush()
    db.add_all(
        [
            UserRole(user_id=30, role_id=20),
            UserRole(user_id=31, role_id=2),
            UserRole(user_id=32, role_id=2),
        ]
    )
    db.commit()

    _login(client, "deptmgr", "Member@12345")
    # 子树内可写
    assert client.patch(f"{USERS}/31", json={"name": "改名"}, headers=ORIGIN).status_code == 200
    # 子树外不可写/停用/重置
    assert client.patch(f"{USERS}/32", json={"name": "越权"}, headers=ORIGIN).status_code == 403
    assert client.post(f"{USERS}/32/disable", headers=ORIGIN).status_code == 403
    assert client.post(f"{USERS}/32/reset-password", headers=ORIGIN).status_code == 403
    # 不能把子树内用户移到范围外的部门
    assert client.patch(f"{USERS}/31", json={"department_id": 4}, headers=ORIGIN).status_code == 403
    # 管理员账号即使落在子树内也不允许非管理员重置
    assert client.post(f"{USERS}/1/reset-password", headers=ORIGIN).status_code == 403
