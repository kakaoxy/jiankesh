from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.security import (
    change_password_limiter,
    change_phone_limiter,
    hash_password,
    hash_session_token,
    login_key_hash,
    mask_phone,
    validate_password,
)
from app.models import AuditLog, AuthLoginAttempt, AuthSession, RolePermission, User
from app.services.auth import cleanup_expired_sessions, get_current_user

ORIGIN = {"origin": "http://localhost:3000"}
LOGIN = "/api/v1/auth/login"
CHANGE_PHONE = "/api/v1/auth/me/phone"


def _login(
    client: TestClient,
    account: str = "admin",
    password: str = "Admin@12345",
    **extra: object,
):
    return client.post(
        LOGIN,
        json={"account": account, "password": password, **extra},
        headers=ORIGIN,
    )


@pytest.fixture(autouse=True)
def _reset_limiter() -> None:
    change_password_limiter.reset()
    change_phone_limiter.reset()


def test_login_success_contract_and_cookie(client: TestClient, db: Session) -> None:
    response = _login(client)

    assert response.status_code == 200
    body = response.json()
    user = body["user"]
    assert user["account"] == "admin"
    assert user["phone_masked"] == "138****0000"
    assert user["department"] == {"id": 1, "name": "运营中心"}
    assert user["roles"] == [{"id": 1, "code": "admin", "name": "管理员", "data_scope": "all"}]
    assert user["effective_scopes"] == ["all"]
    assert "system.user.view" in user["permissions"]
    assert body["must_change_password"] is True
    assert datetime.fromisoformat(body["expires_at"]) > datetime.now(UTC)

    cookie = response.headers["set-cookie"]
    assert "jk_session=" in cookie
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie.lower() or "samesite=lax" in cookie.lower()
    assert "Path=/" in cookie
    # 未勾选「记住设备」时不写 Max-Age，属会话 Cookie。
    assert "Max-Age" not in cookie

    stored = db.scalars(select(AuthSession)).all()
    assert len(stored) == 1
    assert stored[0].token_hash != cookie.split("jk_session=")[1].split(";")[0]

    user_row = db.get(User, 1)
    assert user_row is not None
    assert user_row.last_login_at is not None
    assert user_row.password_hash != "Admin@12345"

    audit = db.scalars(select(AuditLog).where(AuditLog.action_code == "auth.login")).one()
    assert audit.result == "success"
    assert audit.request_id


def test_login_remember_sets_max_age(client: TestClient) -> None:
    response = _login(client, remember=True)

    assert response.status_code == 200
    cookie = response.headers["set-cookie"]
    assert "Max-Age=2592000" in cookie


def test_login_failure_is_uniform_and_audited(client: TestClient, db: Session) -> None:
    wrong_password = _login(client, password="WrongPass@1")
    unknown_account = _login(client, account="nobody", password="WrongPass@1")

    assert wrong_password.status_code == 401
    assert wrong_password.json()["code"] == 40102
    assert wrong_password.json()["message"] == "账号或密码错误"
    assert unknown_account.status_code == 401
    assert unknown_account.json()["code"] == 40102
    assert unknown_account.json()["message"] == wrong_password.json()["message"]
    assert "set-cookie" not in wrong_password.headers

    attempts = db.scalars(select(AuthLoginAttempt)).all()
    assert len(attempts) == 2
    assert all(attempt.success is False for attempt in attempts)
    # 限流表不落明文账号。
    assert all("nobody" not in attempt.login_key_hash for attempt in attempts)

    failures = db.scalars(select(AuditLog).where(AuditLog.action_code == "auth.login_failed")).all()
    assert len(failures) == 2
    assert all("WrongPass@1" not in (log.detail_summary or "") for log in failures)


def test_login_locks_after_five_failures(client: TestClient, db: Session) -> None:
    for _ in range(4):
        assert _login(client, password="WrongPass@1").status_code == 401

    fifth = _login(client, password="WrongPass@1")
    assert fifth.status_code == 423
    assert fifth.json()["code"] == 42301

    user = db.get(User, 1)
    db.refresh(user)
    assert user is not None
    assert user.locked_until is not None
    assert user.locked_until > datetime.now(UTC)

    # 锁定期间即使密码正确也拒绝。
    blocked = _login(client)
    assert blocked.status_code == 423
    assert blocked.json()["code"] == 42301


def test_login_rejects_disabled_account(client: TestClient, db: Session) -> None:
    db.execute(update(User).where(User.id == 2).values(status="disabled"))
    db.commit()

    response = _login(client, account="viewer", password="Viewer@12345")

    assert response.status_code == 401
    assert response.json()["code"] == 40102


def test_login_validation_errors(client: TestClient) -> None:
    empty = client.post(LOGIN, json={"account": "", "password": ""}, headers=ORIGIN)

    assert empty.status_code == 422
    assert empty.json()["code"] == 42201


def test_login_rejects_cross_site_write_with_cookie(client: TestClient) -> None:
    _login(client)

    response = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Admin@12345", "new_password": "Admin@54321"},
        headers={"origin": "https://evil.com"},
    )

    assert response.status_code == 403
    assert response.json()["code"] == 40301


@pytest.mark.parametrize(
    "header_name,header_value",
    [
        ("origin", "http://localhost:3000.evil.example"),
        ("origin", "http://localhost:3000:abc"),
        ("referer", "http://localhost:3000.evil.example/x"),
    ],
)
def test_cross_site_malformed_origin_returns_403_not_500(
    client: TestClient, header_name: str, header_value: str
) -> None:
    """畸形 Origin/Referer 的端口解析异常属于非法来源，必须 403 而非未处理 500。"""
    _login(client)

    response = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Admin@12345", "new_password": "Admin@54321"},
        headers={header_name: header_value},
    )

    assert response.status_code == 403, response.text
    assert response.json()["code"] == 40301


def test_invalid_json_does_not_use_byte_offset_as_field_key(client: TestClient) -> None:
    response = client.post(
        "/api/v1/auth/login",
        content="{bad",
        headers={"Content-Type": "application/json"},
    )

    assert response.status_code == 422
    body = response.json()
    assert body["code"] == 42201
    assert "fieldErrors" not in body


def test_me_requires_session(client: TestClient) -> None:
    response = client.get("/api/v1/auth/me")

    assert response.status_code == 401
    assert response.json()["code"] == 40101


def test_me_returns_masked_phone_and_permissions(client: TestClient) -> None:
    _login(client)

    response = client.get("/api/v1/auth/me")

    assert response.status_code == 200
    body = response.json()
    assert body["user"]["phone_masked"] == "138****0000"
    assert body["user"]["roles"][0]["code"] == "admin"
    assert body["must_change_password"] is True
    assert body["last_login_at"] is not None
    assert "13800000000" not in response.text


def test_expired_session_is_rejected(client: TestClient, db: Session) -> None:
    login = _login(client)
    token = login.cookies["jk_session"]
    db.execute(
        update(AuthSession)
        .where(AuthSession.token_hash == hash_session_token(token))
        .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    db.commit()

    response = client.get("/api/v1/auth/me")

    assert response.status_code == 401
    assert response.json()["code"] == 40101


def test_change_password_rules(client: TestClient) -> None:
    _login(client)

    wrong_current = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Nope@12345", "new_password": "Admin@54321"},
        headers=ORIGIN,
    )
    assert wrong_current.status_code == 422
    assert wrong_current.json()["message"] == "当前密码不正确"

    weak = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Admin@12345", "new_password": "abc"},
        headers=ORIGIN,
    )
    assert weak.status_code == 422
    assert "8–32 位" in weak.json()["message"]

    same = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Admin@12345", "new_password": "Admin@12345"},
        headers=ORIGIN,
    )
    assert same.status_code == 422
    assert same.json()["message"] == "新密码不能与当前密码相同"


def test_change_password_success_revokes_other_sessions(client: TestClient, db: Session) -> None:
    first = _login(client)
    token = first.cookies["jk_session"]
    # 另一个浏览器的会话。
    db.add(
        AuthSession(
            token_hash=hash_session_token("other-token"),
            user_id=1,
            expires_at=datetime.now(UTC) + timedelta(hours=1),
            last_seen_at=datetime.now(UTC),
        )
    )
    db.commit()

    response = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Admin@12345", "new_password": "Admin@54321"},
        headers=ORIGIN,
    )

    assert response.status_code == 200
    assert response.json() == {"ok": True, "must_change_password": False}

    user = db.get(User, 1)
    db.refresh(user)
    assert user is not None
    assert user.must_change_password is False

    current_session = db.scalars(
        select(AuthSession).where(AuthSession.token_hash == hash_session_token(token))
    ).one()
    assert current_session.revoked_at is None
    other = db.scalars(
        select(AuthSession).where(AuthSession.token_hash == hash_session_token("other-token"))
    ).one()
    assert other.revoked_at is not None

    audit = db.scalars(select(AuditLog).where(AuditLog.action_code == "auth.change_password")).one()
    assert audit.sensitive is True

    # 旧密码失效、新密码可登录。
    client.cookies.clear()
    assert _login(client, password="Admin@12345").status_code == 401
    assert _login(client, password="Admin@54321").status_code == 200


def test_change_password_rate_limit(client: TestClient) -> None:
    _login(client)

    for _ in range(5):
        client.post(
            "/api/v1/auth/change-password",
            json={"current_password": "Nope@12345", "new_password": "Admin@54321"},
            headers=ORIGIN,
        )

    limited = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "Admin@12345", "new_password": "Admin@54321"},
        headers=ORIGIN,
    )

    assert limited.status_code == 429
    assert limited.json()["code"] == 42901


def test_logout_is_idempotent_and_revokes_session(client: TestClient, db: Session) -> None:
    login = _login(client)
    token = login.cookies["jk_session"]

    first = client.post("/api/v1/auth/logout", headers=ORIGIN)
    assert first.status_code == 200
    assert first.json() == {"ok": True}
    assert db.scalars(select(AuthSession)).all() == []
    assert client.get("/api/v1/auth/me").status_code == 401

    second = client.post("/api/v1/auth/logout", headers=ORIGIN)
    assert second.status_code == 200
    assert second.json() == {"ok": True}
    # 退出不写业务审计，避免噪音。
    assert db.scalars(select(AuditLog).where(AuditLog.action_code == "auth.logout")).all() == []
    assert token


def test_must_change_password_blocks_business_dependencies(client: TestClient, db: Session) -> None:
    from app.api.deps import require_permission

    _login(client)
    current = get_current_user(db, _request_with_token(client))
    assert current.must_change_password is True
    blocked_phone = client.patch(CHANGE_PHONE, json={"phone": "13900000002"}, headers=ORIGIN)
    assert blocked_phone.status_code == 403
    assert blocked_phone.json()["code"] == 40303

    dependency = require_permission("system.user.view")
    with pytest.raises(AppError) as excinfo:
        dependency(current)
    assert excinfo.value.code == 40303
    assert excinfo.value.status_code == 403

    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()
    refreshed = get_current_user(db, _request_with_token(client))
    assert dependency(refreshed).id == 1


def _request_with_token(client: TestClient):
    from starlette.requests import Request

    token = client.cookies["jk_session"]
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/v1/auth/me",
            "headers": [(b"cookie", f"jk_session={token}".encode())],
            "client": ("127.0.0.1", 1234),
        }
    )


def test_require_permission_denies_without_key(client: TestClient, db: Session) -> None:
    from app.api.deps import require_permission

    _login(client, account="viewer", password="Viewer@12345")
    current = get_current_user(db, _request_with_token(client))

    with pytest.raises(AppError) as excinfo:
        require_permission("system.user.view")(current)

    assert excinfo.value.code == 40301
    assert excinfo.value.status_code == 403


def test_password_hash_uses_bcrypt(client: TestClient, db: Session) -> None:
    user = db.get(User, 1)
    assert user is not None
    assert user.password_hash.startswith("$2b$")
    assert hash_password("Admin@12345") != user.password_hash


def test_login_rate_limit_returns_429(client: TestClient, db: Session) -> None:
    # 同一 IP+账号 15 分钟内第 21 次失败请求触发 42901（T#AUTH-01）。
    limit = settings.auth_login_rate_limit
    for _ in range(limit):
        db.add(
            AuthLoginAttempt(
                user_id=None,
                login_key_hash=login_key_hash("admin"),
                ip="testclient",
                success=False,
                attempted_at=datetime.now(UTC),
            )
        )
    db.commit()

    response = _login(client, password="WrongPass@1")

    assert response.status_code == 429
    assert response.json()["code"] == 42901
    audit = db.scalars(select(AuditLog).where(AuditLog.failure_reason == "rate_limited")).one()
    assert audit.result == "failure"


def test_login_unknown_account_is_uniform_and_audited(client: TestClient, db: Session) -> None:
    response = _login(client, account="ghost", password="WrongPass@1")

    assert response.status_code == 401
    assert response.json()["code"] == 40102
    assert response.json()["message"] == "账号或密码错误"
    attempt = db.scalars(select(AuthLoginAttempt).where(AuthLoginAttempt.user_id.is_(None))).one()
    assert attempt.login_key_hash != "ghost"
    audit = db.scalars(select(AuditLog).where(AuditLog.action_code == "auth.login_failed")).one()
    assert audit.actor_id is None
    assert "ghost" not in (audit.detail_summary or "")


def test_login_accepts_phone_as_account(client: TestClient) -> None:
    response = _login(client, account="13800000000")

    assert response.status_code == 200
    assert response.json()["user"]["account"] == "admin"


def test_require_all_permissions_and_data_scope(client: TestClient, db: Session) -> None:
    from app.api.deps import require_all_permissions, require_data_scope

    db.add(RolePermission(role_id=2, permission_key="system.user.view"))
    db.commit()
    _login(client, account="viewer", password="Viewer@12345")
    current = get_current_user(db, _request_with_token(client))

    with pytest.raises(AppError) as denied:
        require_all_permissions("system.user.view", "system.user.export")(current)
    assert denied.value.code == 40301

    assert require_all_permissions("system.user.view")(current).id == 2

    with pytest.raises(AppError) as no_scope:
        require_data_scope("system.user.view", "all")(current)
    assert no_scope.value.code == 40302

    # 销售角色 data_scope=self_store，命中则通过。
    assert require_data_scope("system.user.view", "self_store")(current).id == 2


def test_password_rules_reject_repeated_and_same_as_account() -> None:
    assert validate_password("Abcdef1!", "someone") is None
    assert validate_password("Abcdef1!", "ABCDEF1!") is not None
    assert validate_password("AAAbb12!", "someone") is not None
    assert validate_password("alllowercase", "someone") is not None
    assert validate_password("Ab1!", "someone") is not None


def test_mask_phone_short_value() -> None:
    assert mask_phone("12345") == "*****"
    assert mask_phone("13800000000") == "138****0000"


def test_cleanup_removes_only_stale_rows(client: TestClient, db: Session) -> None:
    now = datetime.now(UTC)
    db.add_all(
        [
            AuthSession(
                token_hash=hash_session_token("stale"),
                user_id=1,
                expires_at=now - timedelta(days=8),
                last_seen_at=now,
            ),
            AuthSession(
                token_hash=hash_session_token("recent"),
                user_id=1,
                expires_at=now - timedelta(days=1),
                last_seen_at=now,
            ),
            AuthLoginAttempt(
                user_id=None,
                login_key_hash=login_key_hash("old"),
                ip="127.0.0.1",
                success=False,
                attempted_at=now - timedelta(hours=25),
            ),
        ]
    )
    db.commit()

    sessions_deleted, attempts_deleted = cleanup_expired_sessions(db)

    assert sessions_deleted == 1
    assert attempts_deleted == 1
    remaining = db.scalars(select(AuthSession)).all()
    assert [row.token_hash for row in remaining] == [hash_session_token("recent")]


def test_bearer_token_is_accepted(client: TestClient) -> None:
    login = _login(client)
    token = login.cookies["jk_session"]
    client.cookies.clear()

    response = client.get("/api/v1/auth/me", headers={"authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert response.json()["user"]["account"] == "admin"


def test_logout_without_session_is_idempotent(client: TestClient) -> None:
    response = client.post("/api/v1/auth/logout", headers=ORIGIN)

    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_health_returns_status_only(client: TestClient) -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_change_phone_success_updates_profile_and_audit(client: TestClient, db: Session) -> None:
    _login(client)
    # 改手机号属个人资料操作，页面仅在完成强制改密后可达。
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()

    response = client.patch(CHANGE_PHONE, json={"phone": "13900000002"}, headers=ORIGIN)

    assert response.status_code == 200
    assert response.json() == {"ok": True}

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["phone_masked"] == "139****0002"

    user = db.get(User, 1)
    assert user is not None
    db.refresh(user)
    assert user.phone == "13900000002"

    audit = db.scalars(select(AuditLog).where(AuditLog.action_code == "auth.change_phone")).one()
    assert audit.sensitive is True
    assert audit.actor_id == 1
    assert audit.before_json == {"phone": "138****0000"}
    assert audit.after_json == {"phone": "139****0002"}
    assert "13900000002" not in response.text
    assert "13900000002" not in me.text


def test_change_phone_rejects_invalid_same_and_duplicate(client: TestClient, db: Session) -> None:
    _login(client)
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()

    invalid = client.patch(CHANGE_PHONE, json={"phone": "123"}, headers=ORIGIN)
    assert invalid.status_code == 422
    assert invalid.json()["message"] == "请输入有效的 11 位手机号"

    unchanged = client.patch(CHANGE_PHONE, json={"phone": "13800000000"}, headers=ORIGIN)
    assert unchanged.status_code == 422
    assert unchanged.json()["message"] == "新手机号不能与当前手机号相同"

    duplicate = client.patch(CHANGE_PHONE, json={"phone": "13900000001"}, headers=ORIGIN)
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == 40902


def test_change_phone_requires_session_and_same_origin(client: TestClient) -> None:
    anonymous = client.patch(CHANGE_PHONE, json={"phone": "13900000002"}, headers=ORIGIN)
    assert anonymous.status_code == 401

    _login(client)
    cross_site = client.patch(
        CHANGE_PHONE,
        json={"phone": "13900000002"},
        headers={"origin": "http://evil.example"},
    )
    assert cross_site.status_code == 403
