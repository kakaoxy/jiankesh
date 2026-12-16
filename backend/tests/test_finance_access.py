"""P1-01 回归：财务模块仅 finance/admin 可用，内置 operations 默认不含 finance.order.view。

049 §3/§9：所有 `/finance/*` 端点只认 `finance.order.view`。本文件按
`DEFAULT_ROLE_PERMISSIONS` 建内置角色，验证默认授权、`/auth/me` 与接口守卫闭环。
测试账号与数据全部虚构。
"""

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.business_permissions import DEFAULT_ROLE_PERMISSIONS
from app.core.config import settings
from app.core.security import hash_password
from app.models import AuditLog, Role, RolePermission, User, UserRole

ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"
ME = "/api/v1/auth/me"
FINANCE = "/api/v1/finance"
ORDERS = f"{FINANCE}/orders"
REMINDERS = f"{FINANCE}/reminders"
ADMIN_ACCOUNT = "admin"
ADMIN_PASSWORD = "Admin@12345"
MEMBER_PASSWORD = "Member@12345"


def _seed_builtin_role(db: Session, *, code: str, name: str, data_scope: str) -> Role:
    """按 DEFAULT_ROLE_PERMISSIONS 建内置角色，等价于全新库由迁移种下的默认授权。"""
    role = Role(code=code, name=name, data_scope=data_scope, is_builtin=True)
    db.add(role)
    db.flush()
    db.add_all(
        RolePermission(role_id=role.id, permission_key=key)
        for key in DEFAULT_ROLE_PERMISSIONS[code]
    )
    db.commit()
    return role


def _member(db: Session, *, role: Role, name: str, account: str, phone: str) -> User:
    user = User(
        name=name,
        account=account,
        phone=phone,
        password_hash=hash_password(MEMBER_PASSWORD),
        department_id=1,
        status="active",
        must_change_password=False,
    )
    db.add(user)
    db.flush()
    db.add(UserRole(user_id=user.id, role_id=role.id))
    db.commit()
    return user


def _login(client: TestClient, account: str, password: str = MEMBER_PASSWORD) -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


def _me_permissions(client: TestClient) -> list[str]:
    response = client.get(ME, headers=ORIGIN)
    assert response.status_code == 200, response.text
    return response.json()["user"]["permissions"]


def _assert_forbidden(response: httpx.Response, method: str, path: str) -> None:
    assert response.status_code == 403, (method, path, response.text)
    body = response.json()
    assert body["code"] == 40301, (method, path, body)
    assert body["message"] == "无访问权限", (method, path, body)


def test_operations_default_role_has_no_finance_access(client: TestClient, db: Session) -> None:
    """内置 operations 默认授权经 /auth/me 与全部财务读写入口均应被拒。"""
    role = _seed_builtin_role(db, code="operations", name="运营", data_scope="all_orders")
    _member(
        db,
        role=role,
        name="跟单测试甲",
        account="ops_finance_denied",
        phone="13900003001",
    )
    _login(client, "ops_finance_denied")

    me = client.get(ME, headers=ORIGIN)
    assert me.status_code == 200, me.text
    user = me.json()["user"]
    assert [item["code"] for item in user["roles"]] == ["operations"]
    permissions = user["permissions"]
    assert "finance.order.view" not in permissions
    # 其余默认权限正常加载，排除「无任何权限导致 403」的假阳性。
    assert "order.case.view" in permissions

    attempts: tuple[tuple[str, str, dict | None], ...] = (
        ("GET", ORDERS, None),
        ("GET", REMINDERS, None),
        ("GET", f"{REMINDERS}/summary", None),
        ("POST", f"{ORDERS}/advance-subsidy", {"json": {"mode": "mark", "ids": [999999]}}),
        (
            "PUT",
            f"{REMINDERS}/settings",
            {
                "json": {
                    "employee_non_advance_days": 60,
                    "employee_advance_days": 90,
                    "branches": [],
                }
            },
        ),
    )
    for method, path, kwargs in attempts:
        # 写请求需带 Origin 通过跨站校验，确保命中的是财务权限守卫而非来源校验。
        response = client.request(method, path, headers=ORIGIN, **(kwargs or {}))
        _assert_forbidden(response, method, path)

    # 写接口在权限依赖处即被拦截：handler 未执行，也不产生财务审计。
    db.expire_all()
    audit_codes = list(
        db.scalars(
            select(AuditLog.action_code).where(
                AuditLog.action_code.in_(
                    ("finance.advance_subsidy.update", "finance.reminder.settings.update")
                )
            )
        )
    )
    assert audit_codes == []


def test_finance_default_role_keeps_finance_access(client: TestClient, db: Session) -> None:
    """finance 默认授权仍含 finance.order.view，可正常读取财务订单与提醒。"""
    role = _seed_builtin_role(db, code="finance", name="财务", data_scope="finance")
    _member(
        db,
        role=role,
        name="财务测试乙",
        account="finance_allowed",
        phone="13900003002",
    )
    _login(client, "finance_allowed")

    assert "finance.order.view" in _me_permissions(client)

    orders = client.get(ORDERS, headers=ORIGIN)
    assert orders.status_code == 200, orders.text
    assert orders.json()["total"] == 0

    reminders = client.get(REMINDERS, headers=ORIGIN)
    assert reminders.status_code == 200, reminders.text


def test_admin_keeps_finance_access(client: TestClient, db: Session) -> None:
    """管理员仍可读取财务订单（真实库由 0003 种子持有全部可授予业务权限）。"""
    admin = db.get(User, 1)
    assert admin is not None
    admin.must_change_password = False
    # conftest 的 admin 默认只种了 system.*；补回 0003 种子中应有的财务查看权限。
    db.add(RolePermission(role_id=1, permission_key="finance.order.view"))
    db.commit()

    _login(client, ADMIN_ACCOUNT, ADMIN_PASSWORD)
    assert "finance.order.view" in _me_permissions(client)

    orders = client.get(ORDERS, headers=ORIGIN)
    assert orders.status_code == 200, orders.text
    assert orders.json()["total"] == 0
