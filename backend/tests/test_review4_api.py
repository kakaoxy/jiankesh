"""2026-12-17 迭代后审查回归（API/角色域）：越界 int4 ID 返回 404/422 而非 500。"""

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from test_roles import ORIGIN, _admin_ready, _login

from app.core.config import settings
from app.models import RolePermission


def _grant_admin(db: Session, keys: tuple[str, ...]) -> None:
    existing = set(
        db.scalars(select(RolePermission.permission_key).where(RolePermission.role_id == 1))
    )
    db.add_all(
        [RolePermission(role_id=1, permission_key=key) for key in keys if key not in existing]
    )
    db.commit()


def test_out_of_range_ids_return_404_or_422(client: TestClient, db: Session) -> None:
    """越界 int4 的 role/user id 不得触发 DataError 500。"""
    _admin_ready(db)
    _grant_admin(
        db,
        (
            "system.role.view",
            "system.role.update",
            "system.role.create",
            "system.user.view",
        ),
    )
    _login(client)
    assert client.headers.get("origin") is None
    client.headers["origin"] = settings.app_origin
    huge = 10**20

    role = client.get(f"/api/v1/roles/{huge}", headers=ORIGIN)
    assert role.status_code == 404, role.text
    assert role.json()["code"] == 40401
    user = client.get(f"/api/v1/users/{huge}", headers=ORIGIN)
    assert user.status_code == 404, user.text
    assert user.json()["code"] == 40401
    member = client.delete(f"/api/v1/roles/1/members/{huge}", headers=ORIGIN)
    assert member.status_code == 404, member.text
    copy = client.post(
        "/api/v1/roles",
        json={"code": "review4_copy_huge", "name": "审查复制", "copy_from_role_id": huge},
        headers=ORIGIN,
    )
    assert copy.status_code == 422, copy.text
    assert "copy_from_role_id" in copy.json()["fieldErrors"]
