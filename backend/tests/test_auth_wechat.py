import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password, wechat_bind_limiter, wechat_login_limiter
from app.models import (
    AuditLog,
    MiniappWechatBinding,
    RolePermission,
    User,
)
from app.services import auth_wechat
from app.services.wechat.client import WechatApiError

ORIGIN = {"origin": "http://localhost:3000"}
LOGIN = "/api/v1/auth/login"
WECHAT_LOGIN = "/api/v1/auth/wechat/login"
WECHAT_BINDING = "/api/v1/auth/wechat/binding"
VIEWER_PASSWORD = "Viewer@12345"


@pytest.fixture(autouse=True)
def _wechat_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "wechat_miniapp_appid", "wx-test-miniapp")
    monkeypatch.setattr(settings, "wechat_miniapp_appsecret", "test-secret")
    wechat_login_limiter.reset()
    wechat_bind_limiter.reset()


def _login(client: TestClient, account: str, password: str) -> str:
    response = client.post(
        LOGIN,
        json={"account": account, "password": password},
        headers={**ORIGIN, "X-Client": "miniapp"},
    )
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    assert token
    return token


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", **ORIGIN}


def _fake_exchange(monkeypatch: pytest.MonkeyPatch, mapping: dict[str, str]) -> None:
    def exchange(code: str) -> str:
        if code not in mapping:
            raise WechatApiError(40029, "invalid code")
        return mapping[code]

    monkeypatch.setattr(auth_wechat, "exchange_miniapp_code", exchange)


def _bind(client: TestClient, token: str, code: str) -> None:
    response = client.post(WECHAT_BINDING, json={"code": code}, headers=_auth(token))
    assert response.status_code == 200, response.text


def _new_user(db: Session, *, account: str) -> User:
    user = User(
        name="王五",
        account=account,
        phone="13700000002",
        password_hash=hash_password("Member@12345"),
        department_id=1,
        status="active",
        must_change_password=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _admin_ready(db: Session) -> None:
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.add_all(
        [
            RolePermission(role_id=1, permission_key="system.user.reset_password"),
            RolePermission(role_id=1, permission_key="system.user.disable"),
        ]
    )
    db.commit()


def test_bind_then_wechat_login_issues_new_session(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(monkeypatch, {"bind-code": "openid-viewer", "login-code": "openid-viewer"})
    token = _login(client, "viewer", VIEWER_PASSWORD)

    status = client.get(WECHAT_BINDING, headers=_auth(token))
    assert status.status_code == 200
    assert status.json() == {"bound": False, "bound_at": None, "available": True}

    _bind(client, token, "bind-code")
    status = client.get(WECHAT_BINDING, headers=_auth(token))
    assert status.json()["bound"] is True
    assert status.json()["bound_at"] is not None

    response = client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN)
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["access_token"]
    assert payload["user"]["id"] == 2
    assert client.get("/api/v1/auth/me", headers=_auth(payload["access_token"])).status_code == 200

    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "auth.wechat_bind"))
    assert audit is not None
    assert audit.after_json == {"openid_masked": "openid***ewer"}
    assert "openid-viewer" not in str(audit.after_json)


def test_wechat_login_rejects_unbound_wechat(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(monkeypatch, {"login-code": "openid-unbound"})
    response = client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN)
    assert response.status_code == 401
    assert response.json()["code"] == 40103


def test_wechat_login_rejects_disabled_user(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(monkeypatch, {"bind-code": "openid-viewer", "login-code": "openid-viewer"})
    token = _login(client, "viewer", VIEWER_PASSWORD)
    _bind(client, token, "bind-code")
    db.execute(update(User).where(User.id == 2).values(status="disabled"))
    db.commit()

    response = client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN)
    assert response.status_code == 401
    assert response.json()["code"] == 40103


def test_wechat_login_requires_initial_password_change(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(monkeypatch, {"login-code": "openid-admin"})
    db.add(MiniappWechatBinding(user_id=1, openid="openid-admin"))
    db.commit()

    response = client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN)
    assert response.status_code == 403
    assert response.json()["code"] == 40303


def test_binding_conflict_and_own_rebind(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(
        monkeypatch,
        {
            "viewer-a": "openid-a",
            "other-a": "openid-a",
            "other-b": "openid-b",
            "other-c": "openid-c",
            "login-a": "openid-a",
            "login-b": "openid-b",
            "login-c": "openid-c",
        },
    )
    viewer_token = _login(client, "viewer", VIEWER_PASSWORD)
    _bind(client, viewer_token, "viewer-a")

    _new_user(db, account="other")
    other_token = _login(client, "other", "Member@12345")
    conflict = client.post(WECHAT_BINDING, json={"code": "other-a"}, headers=_auth(other_token))
    assert conflict.status_code == 409
    assert conflict.json()["code"] == 40903

    _bind(client, other_token, "other-b")
    _bind(client, other_token, "other-c")
    assert client.post(WECHAT_LOGIN, json={"code": "login-a"}, headers=ORIGIN).status_code == 200
    assert client.post(WECHAT_LOGIN, json={"code": "login-b"}, headers=ORIGIN).status_code == 401
    assert client.post(WECHAT_LOGIN, json={"code": "login-c"}, headers=ORIGIN).status_code == 200


def test_unbind_stops_wechat_login(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(monkeypatch, {"bind-code": "openid-viewer", "login-code": "openid-viewer"})
    token = _login(client, "viewer", VIEWER_PASSWORD)
    _bind(client, token, "bind-code")

    response = client.delete(WECHAT_BINDING, headers=_auth(token))
    assert response.status_code == 200
    assert response.json()["bound"] is False
    assert db.scalar(select(MiniappWechatBinding).where(MiniappWechatBinding.user_id == 2)) is None
    assert client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN).status_code == 401


def test_password_change_revokes_wechat_binding(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(monkeypatch, {"bind-code": "openid-viewer", "login-code": "openid-viewer"})
    token = _login(client, "viewer", VIEWER_PASSWORD)
    _bind(client, token, "bind-code")

    response = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": VIEWER_PASSWORD, "new_password": "NewViewer@12345"},
        headers=_auth(token),
    )
    assert response.status_code == 200, response.text
    assert db.scalar(select(MiniappWechatBinding).where(MiniappWechatBinding.user_id == 2)) is None
    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "auth.wechat_unbind"))
    assert audit is not None
    assert audit.detail_summary == "修改密码解除小程序微信"
    assert audit.after_json == {"openid_masked": "openid***ewer"}
    assert client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN).status_code == 401


def test_logout_unbinds_wechat(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(monkeypatch, {"bind-code": "openid-viewer", "login-code": "openid-viewer"})
    token = _login(client, "viewer", VIEWER_PASSWORD)
    _bind(client, token, "bind-code")

    response = client.post(
        "/api/v1/auth/logout",
        json={"unbind_wechat": True},
        headers=_auth(token),
    )
    assert response.status_code == 200
    assert db.scalar(select(MiniappWechatBinding).where(MiniappWechatBinding.user_id == 2)) is None
    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "auth.wechat_unbind"))
    assert audit is not None
    assert audit.detail_summary == "退出登录解除小程序微信"
    assert audit.after_json == {"openid_masked": "openid***ewer"}
    assert client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN).status_code == 401


def test_admin_reset_and_disable_revoke_wechat_binding(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _fake_exchange(monkeypatch, {"bind-code": "openid-viewer"})
    viewer_token = _login(client, "viewer", VIEWER_PASSWORD)
    _bind(client, viewer_token, "bind-code")
    _admin_ready(db)
    admin_token = _login(client, "admin", "Admin@12345")

    reset = client.post("/api/v1/users/2/reset-password", headers=_auth(admin_token))
    assert reset.status_code == 200, reset.text
    assert db.scalar(select(MiniappWechatBinding).where(MiniappWechatBinding.user_id == 2)) is None

    db.add(MiniappWechatBinding(user_id=2, openid="openid-viewer"))
    db.commit()
    disable = client.post("/api/v1/users/2/disable", headers=_auth(admin_token))
    assert disable.status_code == 200, disable.text
    assert db.scalar(select(MiniappWechatBinding).where(MiniappWechatBinding.user_id == 2)) is None


def test_wechat_login_unavailable_and_invalid_code(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = _login(client, "viewer", VIEWER_PASSWORD)
    monkeypatch.setattr(settings, "wechat_miniapp_appid", "")
    unavailable = client.post(WECHAT_BINDING, json={"code": "x"}, headers=_auth(token))
    assert unavailable.status_code == 503
    assert unavailable.json()["code"] == 50302

    monkeypatch.setattr(settings, "wechat_miniapp_appid", "wx-test-miniapp")
    _fake_exchange(monkeypatch, {})
    invalid = client.post(WECHAT_BINDING, json={"code": "bad"}, headers=_auth(token))
    assert invalid.status_code == 401
    assert invalid.json()["code"] == 40104

    def fail_config(_code: str) -> str:
        raise WechatApiError(40013, "invalid appid")

    monkeypatch.setattr(auth_wechat, "exchange_miniapp_code", fail_config)
    misconfigured = client.post(WECHAT_LOGIN, json={"code": "x"}, headers=ORIGIN)
    assert misconfigured.status_code == 503
    assert misconfigured.json()["code"] == 50302


def test_wechat_login_rate_limit(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "auth_wechat_login_rate_limit", 1)
    wechat_login_limiter.reset()
    _fake_exchange(
        monkeypatch,
        {
            "bind-code": "openid-viewer",
            "ok-code-1": "openid-viewer",
            "ok-code-2": "openid-viewer",
            "login-code": "openid-unbound",
        },
    )
    token = _login(client, "viewer", VIEWER_PASSWORD)
    _bind(client, token, "bind-code")
    # 成功续期不消耗失败额度：同一 IP 连续成功两次后，第一次失败才计数。
    for code in ("ok-code-1", "ok-code-2"):
        ok = client.post(WECHAT_LOGIN, json={"code": code}, headers=ORIGIN)
        assert ok.status_code == 200, ok.text
    first = client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN)
    second = client.post(WECHAT_LOGIN, json={"code": "login-code"}, headers=ORIGIN)
    assert first.status_code == 401
    assert second.status_code == 429
    assert second.json()["code"] == 42901
