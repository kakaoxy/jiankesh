"""合作银行模块测试夹具：复用 seed 演示数据，补授权并登录管理员。"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import RolePermission, User
from scripts.bank_demo_data import reset_demo, seed_demo

BANK_PERMISSIONS = (
    "bank.branch.view",
    "bank.branch.create",
    "bank.branch.update",
    "bank.policy.view",
    "bank.policy.create",
    "bank.policy.update",
    "bank.loan_officer.view",
    "bank.loan_officer.create",
    "bank.loan_officer.update",
)

ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"


def grant_bank_permissions(db: Session, role_id: int = 1) -> None:
    existing = set(
        db.scalars(
            select(RolePermission.permission_key).where(RolePermission.role_id == role_id)
        ).all()
    )
    db.add_all(
        [
            RolePermission(role_id=role_id, permission_key=key)
            for key in BANK_PERMISSIONS
            if key not in existing
        ]
    )
    db.commit()


def login(client: TestClient, account: str = "admin", password: str = "Admin@12345") -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


@pytest.fixture
def bank_env(client: TestClient, db: Session) -> Iterator[Session]:
    """清空并重建演示数据，给 admin 授 bank.* 权限并登录。"""
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()
    grant_bank_permissions(db)
    client.headers["origin"] = settings.app_origin
    reset_demo(db)
    seed_demo(db)
    login(client)
    yield db
    db.expire_all()
