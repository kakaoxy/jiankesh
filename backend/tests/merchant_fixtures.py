"""商户门店模块测试夹具：假数据 + 销售 owner scope。"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models import MerchantAgent, MerchantStore, Role, RolePermission, User, UserRole

MERCHANT_PERMISSIONS = (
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
)

SALES_USERS = (
    (4, "沈嘉禾", "shenjh", "13700004001"),
    (5, "许文澜", "xuwl", "13700004002"),
    (6, "陆时雨", "lusy", "13700004003"),
)
OUTSIDER_ID = 7
PASSWORD = "Merchant@12345"
ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"


def grant_merchant_permissions(db: Session, role_id: int = 1) -> None:
    existing = set(
        db.scalars(
            select(RolePermission.permission_key).where(RolePermission.role_id == role_id)
        ).all()
    )
    db.add_all(
        [
            RolePermission(role_id=role_id, permission_key=key)
            for key in MERCHANT_PERMISSIONS
            if key not in existing
        ]
    )
    db.commit()


def reset_merchant(db: Session) -> None:
    db.execute(delete(MerchantAgent))
    db.execute(delete(MerchantStore))
    db.commit()


def login(client: TestClient, account: str = "admin", password: str = "Admin@12345") -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


def _ensure_sales(db: Session, user_id: int, name: str, account: str, phone: str) -> None:
    if db.get(User, user_id) is not None:
        return
    db.add(
        User(
            id=user_id,
            name=name,
            account=account,
            phone=phone,
            password_hash=hash_password(PASSWORD),
            department_id=1,
            status="active",
            must_change_password=False,
        )
    )
    db.flush()
    db.add(UserRole(user_id=user_id, role_id=2))


def _ensure_outsider(db: Session) -> None:
    if db.get(Role, 3) is None:
        db.add(Role(id=3, code="auditor", name="外部审计", data_scope="all"))
        db.flush()
    if db.get(User, OUTSIDER_ID) is None:
        db.add(
            User(
                id=OUTSIDER_ID,
                name="外部审计",
                account="outsider",
                phone="13700004999",
                password_hash=hash_password(PASSWORD),
                department_id=1,
                status="active",
                must_change_password=False,
            )
        )
        db.flush()
        db.add(UserRole(user_id=OUTSIDER_ID, role_id=3))


@pytest.fixture
def merchant_env(client: TestClient, db: Session) -> Iterator[Session]:
    """清空商户数据，建 4 名销售/1 名无权限用户，授权并登录管理员。"""
    reset_merchant(db)
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    for user_id, name, account, phone in SALES_USERS:
        _ensure_sales(db, user_id, name, account, phone)
    _ensure_outsider(db)
    db.commit()
    grant_merchant_permissions(db, role_id=1)
    grant_merchant_permissions(db, role_id=2)
    for table in ("roles", "users"):
        db.execute(
            text(
                f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                f"COALESCE((SELECT MAX(id) FROM {table}), 1))"
            )
        )
    db.commit()
    client.headers["origin"] = settings.app_origin
    login(client)
    yield db
