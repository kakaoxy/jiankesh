"""服务号微信通知（042）：报单入队、下发状态机、绑定与授权回调。

微信接口全部用 monkeypatch 顶替（C4：模板审核与真机行为不可本地模拟），
测试数据均为虚构员工与门店，不含真实客户信息。
"""

import base64
import hashlib
import os
import re
import struct
from datetime import UTC, date, datetime, time, timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models import (
    AuditLog,
    MerchantStore,
    Role,
    RolePermission,
    User,
    UserRole,
    UserWechatBinding,
    WechatNotification,
)
from app.services import wechat as wechat_service
from app.services.wechat import binding as wechat_binding
from app.services.wechat import client as wechat_client
from app.services.wechat import notify as wechat_notify

ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"
ORDERS = "/api/v1/orders"
WECHAT = "/api/v1/wechat/oa"

PASSWORD = "Admin@12345"
TEMPLATE_ID = "test-template-order-created"
OPENID = "o_test_openid_follow_up"


def _login(client, account: str = "admin", password: str = PASSWORD) -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


def _login_miniapp(client, account: str = "admin") -> str:
    """小程序登录拿 Bearer Token：幂等中间件只对 Bearer + Idempotency-Key 生效。"""
    response = client.post(
        LOGIN,
        json={"account": account, "password": PASSWORD},
        headers={**ORIGIN, "x-client": "miniapp"},
    )
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    assert token
    client.cookies.clear()
    return token


def _grant(db: Session, role_id: int, keys: tuple[str, ...]) -> None:
    existing = set(
        db.scalars(select(RolePermission.permission_key).where(RolePermission.role_id == role_id))
    )
    db.add_all(
        [RolePermission(role_id=role_id, permission_key=key) for key in keys if key not in existing]
    )
    db.commit()


def _ensure_sales_only_role(db: Session) -> int:
    """无跟单权限的角色：用来证明「有账号但没跟单权限」不推送。"""
    role = db.scalar(select(Role).where(Role.code == "sales_only_test"))
    if role is None:
        role = Role(code="sales_only_test", name="纯销售测试", data_scope="self_store")
        db.add(role)
        db.commit()
    return role.id


def _add_user(
    db: Session,
    *,
    role_id: int,
    name: str,
    phone: str,
    status: str = "active",
) -> User:
    suffix = uuid4().hex[:6]
    user = User(
        name=name,
        account=f"wx{suffix}",
        phone=phone,
        password_hash=hash_password(PASSWORD),
        department_id=1,
        status=status,
        must_change_password=False,
    )
    db.add(user)
    db.flush()
    db.add(UserRole(user_id=user.id, role_id=role_id))
    db.commit()
    return user


@pytest.fixture
def wechat_env(client, db: Session, monkeypatch: pytest.MonkeyPatch):
    """开启开关并造：管理员+跟单人+纯销售+停用跟单人、一家门店、一个已绑定微信。"""
    monkeypatch.setattr(settings, "wechat_oa_enabled", True)
    monkeypatch.setattr(settings, "wechat_oa_template_id", TEMPLATE_ID)
    monkeypatch.setattr(settings, "wechat_oa_miniprogram_appid", "wx-test-miniapp")
    db.execute(update(User).where(User.id.in_([1, 2])).values(must_change_password=False))
    db.commit()
    # 角色 1（管理员）可报单；角色 1/2 都具备跟单权限，故 user 1 与 user 2 同为收件人。
    _grant(db, 1, ("order.appointment.create", "order.dispatch.view", "order.case.update"))
    _grant(db, 2, ("order.case.update",))

    sales_only_role_id = _ensure_sales_only_role(db)
    follow_up = _add_user(db, role_id=2, name="跟单甲", phone="13900000003")
    sales_only = _add_user(db, role_id=sales_only_role_id, name="纯销售乙", phone="13900000004")
    disabled = _add_user(db, role_id=2, name="停用丙", phone="13900000005", status="disabled")

    store = MerchantStore(owner_id=1, name=f"测试报单门店{uuid4().hex[:4]}", status="active")
    db.add(store)
    db.flush()
    db.add(
        UserWechatBinding(
            user_id=follow_up.id,
            openid=OPENID,
            subscribe_status="subscribed",
        )
    )
    db.commit()

    client.headers["origin"] = settings.app_origin
    _login(client)
    return {
        "store_id": store.id,
        "follow_up_id": follow_up.id,
        "sales_only": sales_only,
        "disabled_id": disabled.id,
    }


def _order_payload(store_id: int, **overrides) -> dict:
    data = {
        "appointment_date": date.today().isoformat(),
        "appointment_time": "14:30",
        "appointment_address": "上海市浦东新区测试路 1 号",
        "customer_name": "测试客户甲",
        "customer_phone": "13800001111",
        "store_id": store_id,
        "store_name": "测试门店",
        "contract_amount": "3000000.00",
        "loan_method": "商贷",
        "loan_amount": "2000000.00",
        "commercial_loan_amount": "2000000.00",
        "special_note": "演示假数据",
    }
    data.update(overrides)
    return data


def _create_order(client, payload: dict, *, idem_key: str | None = None):
    headers = dict(ORIGIN)
    if idem_key:
        headers["Idempotency-Key"] = idem_key
    response = client.post(ORDERS, json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def _bound_notification(db: Session, order_id: int, user_id: int) -> WechatNotification:
    db.expire_all()
    row = db.scalar(
        select(WechatNotification).where(
            WechatNotification.order_id == order_id, WechatNotification.user_id == user_id
        )
    )
    assert row is not None
    return row


def _notifications(db: Session, order_id: int) -> list[WechatNotification]:
    db.expire_all()
    return list(
        db.scalars(
            select(WechatNotification)
            .where(WechatNotification.order_id == order_id)
            .order_by(WechatNotification.user_id)
        )
    )


def test_order_created_enqueues_only_follow_up_active_users(client, db: Session, wechat_env):
    order = _create_order(client, _order_payload(wechat_env["store_id"]))
    rows = _notifications(db, order["id"])

    assert {row.user_id for row in rows} == {1, 2, wechat_env["follow_up_id"]}
    assert wechat_env["sales_only"].id not in {row.user_id for row in rows}
    assert wechat_env["disabled_id"] not in {row.user_id for row in rows}

    bound = next(row for row in rows if row.user_id == wechat_env["follow_up_id"])
    assert bound.status == wechat_notify.STATUS_PENDING
    assert bound.to_openid == OPENID
    assert bound.template_id == TEMPLATE_ID
    assert bound.page == f"pages/order/detail/index?id={order['id']}&mode=ops"
    # C2：消息内容不含客户姓名/手机号。
    flattened = str(bound.payload)
    assert "测试客户甲" not in flattened
    assert "13800001111" not in flattened
    # 047（模板「客户预约成功通知」）：客户名称 → 预约单号占位；预约服务 → 贷款方式；
    # 预约时间 → time 型年月日时分；预约对象 → 门店·销售人。
    assert set(bound.payload) == {"thing1", "thing3", "time6", "thing13"}
    assert bound.payload["thing1"]["value"] == f"预约单号 {order['appointment_no']}"
    assert bound.payload["thing3"]["value"] == "商贷"
    assert re.fullmatch(r"\d{4}年\d{1,2}月\d{1,2}日 \d{2}:\d{2}", bound.payload["time6"]["value"])
    # 门店取订单上的 store_name（门店档案名），后缀是当前登录的销售人姓名
    assert "测试报单门店" in bound.payload["thing13"]["value"]
    assert "陈知行" in bound.payload["thing13"]["value"]
    assert len(bound.payload["thing13"]["value"]) <= 20

    unbound = next(row for row in rows if row.user_id == 1)
    assert unbound.status == wechat_notify.STATUS_SKIPPED
    assert unbound.error_code == "NO_BINDING"
    assert unbound.to_openid is None


def test_disabled_switch_writes_nothing(client, db: Session, wechat_env, monkeypatch):
    monkeypatch.setattr(settings, "wechat_oa_enabled", False)
    order = _create_order(client, _order_payload(wechat_env["store_id"]))
    assert _notifications(db, order["id"]) == []


def test_replayed_order_does_not_duplicate_notifications(client, db: Session, wechat_env):
    payload = _order_payload(wechat_env["store_id"])
    key = uuid4().hex
    token = _login_miniapp(client)
    headers = {**ORIGIN, "Authorization": f"Bearer {token}", "Idempotency-Key": key}
    created = client.post(ORDERS, json=payload, headers=headers)
    assert created.status_code == 201, created.text
    first = created.json()
    before = len(_notifications(db, first["id"]))
    response = client.post(ORDERS, json=payload, headers=headers)
    assert response.status_code == 201
    assert response.json()["id"] == first["id"]
    assert len(_notifications(db, first["id"])) == before


def test_drain_sends_bound_notifications(client, db: Session, wechat_env, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(wechat_notify, "send_template_message", sent.append)

    order = _create_order(client, _order_payload(wechat_env["store_id"]))
    handled = wechat_service.drain_pending(db)

    assert handled == 1  # 只有一个已绑定用户
    assert len(sent) == 1
    assert sent[0]["touser"] == OPENID
    assert sent[0]["template_id"] == TEMPLATE_ID
    assert sent[0]["client_msg_id"] == f"order.created:{order['id']}:{wechat_env['follow_up_id']}"
    assert (
        sent[0]["miniprogram"]["pagepath"] == f"pages/order/detail/index?id={order['id']}&mode=ops"
    )

    row = _bound_notification(db, order["id"], wechat_env["follow_up_id"])
    assert row.status == wechat_notify.STATUS_SENT
    assert row.sent_at is not None
    # 重复 drain 不会重发已发记录。
    assert wechat_service.drain_pending(db) == 0
    assert len(sent) == 1


def test_drain_falls_back_to_miniapp_appid(client, db: Session, wechat_env, monkeypatch):
    """OA 专用 AppID 未配置时回退小程序登录用 AppID，跳转链接不丢。"""
    sent: list[dict] = []
    monkeypatch.setattr(wechat_notify, "send_template_message", sent.append)
    monkeypatch.setattr(settings, "wechat_oa_miniprogram_appid", "")
    monkeypatch.setattr(settings, "wechat_miniapp_appid", "wx-fallback-appid")

    _create_order(client, _order_payload(wechat_env["store_id"]))
    assert wechat_service.drain_pending(db) == 1
    assert sent[0]["miniprogram"]["appid"] == "wx-fallback-appid"


def test_drain_omits_miniprogram_without_any_appid(client, db: Session, wechat_env, monkeypatch):
    """两个 AppID 都为空时不带 miniprogram 字段，避免向微信提交空 appid。"""
    sent: list[dict] = []
    monkeypatch.setattr(wechat_notify, "send_template_message", sent.append)
    monkeypatch.setattr(settings, "wechat_oa_miniprogram_appid", "")
    monkeypatch.setattr(settings, "wechat_miniapp_appid", "")

    _create_order(client, _order_payload(wechat_env["store_id"]))
    assert wechat_service.drain_pending(db) == 1
    assert "miniprogram" not in sent[0]


def test_order_created_pagepath_is_per_order(client, db: Session, wechat_env):
    """每条通知的落点带自己的订单 id 与跟单视角，不能共用全局列表页。"""
    from urllib.parse import parse_qs, urlsplit

    first = _create_order(client, _order_payload(wechat_env["store_id"]))
    second = _create_order(client, _order_payload(wechat_env["store_id"]))
    first_row = _bound_notification(db, first["id"], wechat_env["follow_up_id"])
    second_row = _bound_notification(db, second["id"], wechat_env["follow_up_id"])

    assert first_row.page != second_row.page
    parsed = urlsplit(first_row.page or "")
    assert parsed.path == "pages/order/detail/index"
    assert parse_qs(parsed.query) == {"id": [str(first["id"])], "mode": ["ops"]}
    assert second_row.page == f"pages/order/detail/index?id={second['id']}&mode=ops"


def test_unsubscribed_error_marks_binding(client, db: Session, wechat_env, monkeypatch):
    def _raise(_body):
        raise wechat_client.WechatApiError(40003, "invalid openid")

    monkeypatch.setattr(wechat_notify, "send_template_message", _raise)
    order = _create_order(client, _order_payload(wechat_env["store_id"]))
    wechat_service.drain_pending(db)

    row = _bound_notification(db, order["id"], wechat_env["follow_up_id"])
    assert row.status == wechat_notify.STATUS_FAILED
    assert row.error_code == "40003"
    binding = db.scalar(
        select(UserWechatBinding).where(UserWechatBinding.user_id == wechat_env["follow_up_id"])
    )
    assert binding is not None
    assert binding.subscribe_status == "unsubscribed"


def test_transient_error_retries_then_fails(client, db: Session, wechat_env, monkeypatch):
    def _raise(_body):
        raise wechat_client.WechatApiError(45009, "api freq out of limit")

    monkeypatch.setattr(wechat_notify, "send_template_message", _raise)
    order = _create_order(client, _order_payload(wechat_env["store_id"]))

    wechat_service.drain_pending(db)
    row = _bound_notification(db, order["id"], wechat_env["follow_up_id"])
    assert row.status == wechat_notify.STATUS_PENDING
    assert row.attempts == 1
    assert row.next_attempt_at > datetime.now(UTC)

    # 退避到期后仍未恢复，累计到上限转终态失败。
    for _ in range(wechat_notify.MAX_ATTEMPTS):
        db.execute(
            WechatNotification.__table__.update()
            .where(WechatNotification.id == row.id)
            .values(next_attempt_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        db.commit()
        wechat_service.drain_pending(db)
    final = _bound_notification(db, order["id"], wechat_env["follow_up_id"])
    assert final.status == wechat_notify.STATUS_FAILED
    assert final.attempts >= wechat_notify.MAX_ATTEMPTS


def test_network_error_is_retried(client, db: Session, wechat_env, monkeypatch):
    def _raise(_body):
        raise wechat_client.WechatTransportError("timeout")

    monkeypatch.setattr(wechat_notify, "send_template_message", _raise)
    order = _create_order(client, _order_payload(wechat_env["store_id"]))
    wechat_service.drain_pending(db)

    row = _bound_notification(db, order["id"], wechat_env["follow_up_id"])
    assert row.status == wechat_notify.STATUS_PENDING
    assert row.error_code == "NETWORK"


def test_unexpected_exception_is_recorded(client, db: Session, wechat_env, monkeypatch):
    """兜底：非 HTTP 异常（如依赖缺失）也必须落失败痕迹，不能让记录停在 pending。"""

    def _raise(_body):
        raise ImportError("Using SOCKS proxy, but the 'socksio' package is not installed.")

    monkeypatch.setattr(wechat_notify, "send_template_message", _raise)
    order = _create_order(client, _order_payload(wechat_env["store_id"]))
    wechat_service.drain_pending(db)

    row = _bound_notification(db, order["id"], wechat_env["follow_up_id"])
    assert row.error_code == "EXCEPTION"
    assert row.attempts == 1
    assert row.status == wechat_notify.STATUS_PENDING


def test_access_token_cached_and_refreshed(monkeypatch):
    """token 命中缓存只取一次；40001 时强制刷新并重试成功。"""
    wechat_client.reset_token_cache()
    calls: list[str] = []
    state = {"fail_next_send": False}

    def _fake_post(path: str, body: dict) -> dict:
        calls.append(path)
        if path.startswith("/cgi-bin/stable_token"):
            return {"access_token": "T", "expires_in": 7200}
        if state["fail_next_send"]:
            state["fail_next_send"] = False
            raise wechat_client.WechatApiError(40001, "invalid credential")
        return {"errcode": 0, "errmsg": "ok", "msgid": 1}

    monkeypatch.setattr(wechat_client, "_post_json", _fake_post)
    monkeypatch.setattr(settings, "wechat_oa_appid", "appid")
    monkeypatch.setattr(settings, "wechat_oa_appsecret", "secret")

    wechat_client.send_template_message({"touser": "o1"})
    wechat_client.send_template_message({"touser": "o1"})
    token_calls = [path for path in calls if path.startswith("/cgi-bin/stable_token")]
    assert len(token_calls) == 1

    state["fail_next_send"] = True
    wechat_client.send_template_message({"touser": "o1"})
    token_calls = [path for path in calls if path.startswith("/cgi-bin/stable_token")]
    assert len(token_calls) == 2
    wechat_client.reset_token_cache()


def test_bind_ticket_authorize_and_callback(client, db: Session, wechat_env, monkeypatch):
    response = client.post(f"{WECHAT}/bind-ticket", headers=ORIGIN)
    assert response.status_code == 200, response.text
    bind_url = response.json()["url"]
    assert "/wx/bind?ticket=" in bind_url
    ticket = bind_url.split("ticket=", 1)[1]

    authorize = client.get(f"{WECHAT}/authorize?ticket={ticket}", follow_redirects=False)
    assert authorize.status_code == 302
    location = authorize.headers["location"]
    assert location.startswith("https://open.weixin.qq.com/connect/oauth2/authorize")
    state = location.split("&state=", 1)[1].split("#", 1)[0]

    monkeypatch.setattr(
        wechat_client,
        "_get_json",
        lambda path, params: {"openid": "o_admin_openid", "errcode": 0},
    )
    callback = client.get(f"{WECHAT}/callback?code=fakecode&state={state}", follow_redirects=False)
    assert callback.status_code == 302
    assert "/wx/bind?result=ok" in callback.headers["location"]

    binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == 1))
    assert binding is not None
    assert binding.openid == "o_admin_openid"
    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "wechat.oa.bind"))
    assert audit is not None
    assert audit.sensitive is True


def test_callback_rejects_tampered_state(client):
    response = client.get(
        f"{WECHAT}/callback?code=abc&state=state.1.9999999999", follow_redirects=False
    )
    assert response.status_code == 302
    assert "result=expired" in response.headers["location"]


def test_callback_conflict_when_openid_belongs_to_other(
    client, db: Session, wechat_env, monkeypatch
):
    response = client.post(f"{WECHAT}/bind-ticket", headers=ORIGIN)
    ticket = response.json()["url"].split("ticket=", 1)[1]
    authorize = client.get(f"{WECHAT}/authorize?ticket={ticket}", follow_redirects=False)
    state = authorize.headers["location"].split("&state=", 1)[1].split("#", 1)[0]

    monkeypatch.setattr(
        wechat_client,
        "_get_json",
        lambda path, params: {"openid": OPENID, "errcode": 0},
    )
    callback = client.get(f"{WECHAT}/callback?code=fakecode&state={state}", follow_redirects=False)
    assert callback.status_code == 302
    assert "result=conflict" in callback.headers["location"]
    # 冲突不能改坏原绑定。
    binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.openid == OPENID))
    assert binding is not None
    assert binding.user_id == wechat_env["follow_up_id"]


def test_status_reports_binding_and_switch(client, db: Session, wechat_env, monkeypatch):
    monkeypatch.setattr(settings, "wechat_oa_template_id", "")
    status = client.get(f"{WECHAT}/status", headers=ORIGIN)
    assert status.status_code == 200
    body = status.json()
    assert body["enabled"] is True
    assert body["template_ready"] is False
    assert body["bound"] is False

    monkeypatch.setattr(settings, "wechat_oa_enabled", False)
    ticket = client.post(f"{WECHAT}/bind-ticket", headers=ORIGIN)
    assert ticket.status_code == 409
    assert ticket.json()["code"] == 40910


def test_refresh_status_records_subscription(client, db: Session, wechat_env, monkeypatch):
    """关注状态刷新由服务层复核并提交，接口只回状态（BE-01）。"""
    db.add(UserWechatBinding(user_id=1, openid="o_admin_refresh", subscribe_status="unknown"))
    db.commit()

    monkeypatch.setattr(wechat_binding, "is_subscribed", lambda openid: True)
    subscribed = client.post(f"{WECHAT}/refresh-status", headers=ORIGIN)
    assert subscribed.status_code == 200, subscribed.text
    assert subscribed.json()["subscribe_status"] == "subscribed"

    monkeypatch.setattr(wechat_binding, "is_subscribed", lambda openid: False)
    unsubscribed = client.post(f"{WECHAT}/refresh-status", headers=ORIGIN)
    assert unsubscribed.status_code == 200, unsubscribed.text
    assert unsubscribed.json()["subscribe_status"] == "unsubscribed"

    db.expire_all()
    binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == 1))
    assert binding is not None
    assert binding.subscribe_status == "unsubscribed"
    assert binding.subscribe_checked_at is not None


def test_refresh_status_without_binding_is_404(client, wechat_env):
    response = client.post(f"{WECHAT}/refresh-status", headers=ORIGIN)
    assert response.status_code == 404
    assert response.json()["code"] == 40410


def test_notifications_endpoint_requires_follow_up_permission(client, db: Session, wechat_env):
    order = _create_order(client, _order_payload(wechat_env["store_id"]))
    listing = client.get(f"{WECHAT}/notifications?order_id={order['id']}", headers=ORIGIN)
    assert listing.status_code == 200
    items = listing.json()["items"]
    assert len(items) == 3
    assert {item["status"] for item in items} == {"pending", "skipped"}
    assert all(item["user_name"] for item in items)

    # 无跟单权限的纯销售看不到下发记录。
    client.post(f"{LOGIN}/logout", headers=ORIGIN)
    _login(client, account=wechat_env["sales_only"].account)
    forbidden = client.get(f"{WECHAT}/notifications?order_id={order['id']}", headers=ORIGIN)
    assert forbidden.status_code == 403


def test_payload_fields_follow_wechat_limits():
    """thing ≤20 字、time 为年月日+时分；超长截断而不是让整条消息 47003 失败。"""
    from app.services.wechat.payload import build_order_created_data

    order = SimpleNamespace(
        appointment_no="A-1001",
        loan_method="组合贷",
        appointment_date=date(2026, 12, 20),
        appointment_time=time(9, 5),
        store_name="一个名字特别特别长的测试门店名称啊",
        sales_name="测试销售人",
    )
    data = build_order_created_data(order)
    assert data["thing1"]["value"] == "预约单号 A-1001"
    assert len(data["thing1"]["value"]) <= 20
    assert data["thing3"]["value"] == "组合贷"
    assert data["time6"]["value"] == "2026年12月20日 09:05"
    assert len(data["thing13"]["value"]) <= 20
    assert data["thing13"]["value"].endswith("…")

    # 时间缺失时只给日期；门店/销售人缺失给兜底文案。
    empty = SimpleNamespace(
        appointment_no="A-1002",
        loan_method=None,
        appointment_date=date(2026, 1, 3),
        appointment_time=None,
        store_name=None,
        sales_name=None,
    )
    fallback = build_order_created_data(empty)
    assert fallback["time6"]["value"] == "2026年1月3日"
    assert fallback["thing3"]["value"] == "未填写"
    assert fallback["thing13"]["value"] == "未填写"
    assert fallback["thing1"]["value"] == "预约单号 A-1002"
    assert len(fallback["thing1"]["value"]) <= 20


def test_follow_up_recipients_match_dispatch_candidates(client, db: Session, wechat_env):
    """提醒收件人必须与「跟单人/接待人候选」同口径（C3）。"""
    from app.services.orders.queries import list_follow_up_options

    options = {option.id for option in list_follow_up_options(db)}
    recipients = {user_id for user_id, _ in wechat_notify.follow_up_recipients(db)}
    assert recipients == options
    assert db.scalar(select(func.count()).select_from(UserWechatBinding)) == 1
    assert wechat_env["follow_up_id"] in recipients


# ---------------------------------------------------------------------------
# 扫码绑定（服务号消息推送 / 带参二维码）——2026-12-17 起的绑定主路径
# ---------------------------------------------------------------------------

PUSH_TOKEN = "push-token-for-test"


def _signature(*parts: str) -> str:
    return hashlib.sha1("".join(sorted(parts)).encode("utf-8")).hexdigest()


def _event_xml(*, event: str, openid: str, event_key: str = "") -> str:
    return (
        "<xml><ToUserName><![CDATA[gh_test]]></ToUserName>"
        f"<FromUserName><![CDATA[{openid}]]></FromUserName>"
        "<CreateTime>1797490000</CreateTime><MsgType><![CDATA[event]]></MsgType>"
        f"<Event><![CDATA[{event}]]></Event><EventKey><![CDATA[{event_key}]]></EventKey></xml>"
    )


def _post_event(client, xml: str, *, timestamp: str = "1797490000", nonce: str = "n1"):
    signature = _signature(PUSH_TOKEN, timestamp, nonce)
    return client.post(
        f"{WECHAT}/event?signature={signature}&timestamp={timestamp}&nonce={nonce}",
        content=xml.encode("utf-8"),
        headers={"Content-Type": "application/xml"},
    )


@pytest.fixture
def push_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "wechat_oa_push_token", PUSH_TOKEN)
    monkeypatch.setattr(settings, "wechat_oa_aes_key", "")
    return PUSH_TOKEN


def test_event_url_verification_echo(client, push_env):
    timestamp, nonce = "1797490000", "n1"
    signature = _signature(PUSH_TOKEN, timestamp, nonce)
    ok = client.get(
        f"{WECHAT}/event?signature={signature}&timestamp={timestamp}&nonce={nonce}&echostr=hello"
    )
    assert ok.status_code == 200
    assert ok.text == "hello"

    bad = client.get(
        f"{WECHAT}/event?signature=deadbeef&timestamp={timestamp}&nonce={nonce}&echostr=hello"
    )
    assert bad.status_code == 403


def test_subscribe_event_with_qrscene_binds_openid(client, db: Session, wechat_env, push_env):
    from app.services.wechat import issue_ticket

    ticket = issue_ticket(1)
    response = _post_event(
        client, _event_xml(event="subscribe", openid="o_scanned_new", event_key=f"qrscene_{ticket}")
    )
    assert response.status_code == 200
    # 扫码绑定成功 → 被动回复一条文本（已关注用户扫码本来没有任何提示）
    assert "<MsgType><![CDATA[text]]></MsgType>" in response.text
    assert "报单提醒已开启" in response.text
    assert "o_scanned_new" in response.text

    binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == 1))
    db.refresh(binding) if binding is not None else None
    assert binding is not None
    assert binding.openid == "o_scanned_new"
    assert binding.subscribe_status == "subscribed"


def test_scan_event_for_existing_follower_binds_openid(client, db: Session, wechat_env, push_env):
    from app.services.wechat import issue_ticket

    ticket = issue_ticket(2)
    response = _post_event(
        client, _event_xml(event="SCAN", openid="o_scanned_old", event_key=ticket)
    )
    assert response.status_code == 200
    binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == 2))
    assert binding is not None
    assert binding.openid == "o_scanned_old"
    assert binding.subscribe_status == "subscribed"


def test_scan_event_writes_masked_bind_audit(client, db: Session, wechat_env, push_env):
    from app.services.wechat import issue_ticket

    response = _post_event(
        client,
        _event_xml(event="SCAN", openid="o_scan_audit", event_key=issue_ticket(1)),
    )
    assert response.status_code == 200
    db.expire_all()
    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "wechat.oa.bind"))
    assert audit is not None
    assert audit.actor_id == 1
    assert audit.actor_name == "陈知行"
    assert audit.sensitive is True
    assert audit.result == "success"
    assert audit.object_type == "user"
    assert audit.object_id == "1"
    assert audit.detail_summary == "绑定服务号微信 o_scan***udit"
    assert "o_scan_audit" not in str(audit.after_json)


def test_bind_internal_error_is_not_reported_as_conflict(
    client, db: Session, wechat_env, push_env, monkeypatch
):
    from app.services.wechat import event as wechat_event
    from app.services.wechat import issue_ticket
    from app.services.wechat.event import REPLY_BIND_CONFLICT, REPLY_BIND_EXPIRED

    def _boom(*_args, **_kwargs):
        raise RuntimeError("temporary db failure")

    monkeypatch.setattr(wechat_event, "bind_openid", _boom)
    response = _post_event(
        client,
        _event_xml(event="SCAN", openid="o_internal_err", event_key=issue_ticket(1)),
    )
    assert response.status_code == 200
    assert response.text == "success"
    assert REPLY_BIND_CONFLICT not in response.text
    assert db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == 1)) is None

    monkeypatch.setattr(wechat_event, "verify_ticket", _boom)
    response = _post_event(
        client,
        _event_xml(event="SCAN", openid="o_internal_err", event_key="ticket.1.1.sig"),
    )
    assert response.status_code == 200
    assert response.text == "success"
    assert REPLY_BIND_EXPIRED not in response.text


def test_event_with_bad_signature_is_rejected(client, db: Session, push_env):
    from app.services.wechat import issue_ticket

    ticket = issue_ticket(1)
    xml = _event_xml(event="subscribe", openid="o_bad_sig", event_key=f"qrscene_{ticket}")
    response = client.post(
        f"{WECHAT}/event?signature=bad&timestamp=1797490000&nonce=n1",
        content=xml.encode("utf-8"),
        headers={"Content-Type": "application/xml"},
    )
    assert response.status_code == 403
    assert db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == 1)) is None


def test_non_ascii_signature_and_ticket_are_rejected_without_500(client, push_env):
    """未登录请求携带非 ASCII 签名/票据时按验签失败处理，不能抛 TypeError 变成 500。"""
    params = {"signature": "中文签名", "timestamp": "1797490000", "nonce": "n1"}
    verify = client.get(f"{WECHAT}/event", params={**params, "echostr": "hello"})
    assert verify.status_code == 403

    body = _event_xml(event="SCAN", openid="o_bad_encoding", event_key="x")
    event = client.post(
        f"{WECHAT}/event",
        params=params,
        content=body.encode("utf-8"),
        headers={"Content-Type": "application/xml"},
    )
    assert event.status_code == 403

    authorize = client.get(
        f"{WECHAT}/authorize",
        params={"ticket": "ticket.1.1797490000.中文"},
        follow_redirects=False,
    )
    assert authorize.status_code == 302
    assert "result=expired" in authorize.headers["location"]

    callback = client.get(
        f"{WECHAT}/callback",
        params={"code": "abc", "state": "state.1.1797490000.中文"},
        follow_redirects=False,
    )
    assert callback.status_code == 302
    assert "result=expired" in callback.headers["location"]


def test_unsubscribe_event_marks_binding(client, db: Session, wechat_env, push_env):
    response = _post_event(client, _event_xml(event="unsubscribe", openid=OPENID))
    assert response.status_code == 200
    binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.openid == OPENID))
    db.refresh(binding)
    assert binding.subscribe_status == "unsubscribed"


def test_encrypted_subscribe_event_is_decrypted_and_binds(
    client, db: Session, wechat_env, push_env, monkeypatch
):
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    from app.services.wechat import issue_ticket

    aes_key_b64 = base64.b64encode(os.urandom(32)).decode("ascii").rstrip("=")
    monkeypatch.setattr(settings, "wechat_oa_aes_key", aes_key_b64)
    ticket = issue_ticket(2)
    plain_xml = _event_xml(
        event="subscribe", openid="o_aes_bound", event_key=f"qrscene_{ticket}"
    ).encode("utf-8")

    key = base64.b64decode(aes_key_b64 + "=")
    raw = (
        os.urandom(16)
        + struct.pack(">I", len(plain_xml))
        + plain_xml
        + settings.wechat_oa_appid.encode()
    )
    pad = 32 - len(raw) % 32
    raw += bytes([pad]) * pad
    encryptor = Cipher(algorithms.AES(key), modes.CBC(key[:16])).encryptor()
    encrypted = base64.b64encode(encryptor.update(raw) + encryptor.finalize()).decode("ascii")
    body = (
        "<xml><ToUserName><![CDATA[gh_test]]></ToUserName>"
        f"<Encrypt><![CDATA[{encrypted}]]></Encrypt></xml>"
    )

    timestamp, nonce = "1797490000", "n1"
    msg_signature = _signature(PUSH_TOKEN, timestamp, nonce, encrypted)
    response = client.post(
        f"{WECHAT}/event?signature={_signature(PUSH_TOKEN, timestamp, nonce)}"
        f"&timestamp={timestamp}&nonce={nonce}&encrypt_type=aes&msg_signature={msg_signature}",
        content=body.encode("utf-8"),
        headers={"Content-Type": "application/xml"},
    )
    assert response.status_code == 200
    # 安全模式：被动回复也要加密（Encrypt/MsgSignature/TimeStamp/Nonce）
    assert "<Encrypt>" in response.text
    assert "<MsgSignature>" in response.text
    encrypted_reply = response.text.split("<Encrypt><![CDATA[", 1)[1].split("]]>", 1)[0]
    from app.services.wechat.event import decrypt_message

    plain_reply = decrypt_message(encrypted_reply)
    assert "报单提醒已开启" in plain_reply
    binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == 2))
    assert binding is not None
    assert binding.openid == "o_aes_bound"


def test_qrcode_endpoint_returns_showqrcode_url(
    client, db: Session, wechat_env, monkeypatch, push_env
):
    import app.api.routes.wechat as wechat_route

    monkeypatch.setattr(
        wechat_route, "create_temp_qrcode", lambda scene, expire_seconds=300: "QR+/=ticket"
    )
    response = client.post(f"{WECHAT}/qrcode", headers=ORIGIN)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["qrcode_url"].startswith("https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=")
    # ticket 里的 + / = 必须被 URL 编码
    assert "QR%2B%2F%3Dticket" in body["qrcode_url"]
    assert body["expires_in"] == 300

    monkeypatch.setattr(settings, "wechat_oa_enabled", False)
    disabled = client.post(f"{WECHAT}/qrcode", headers=ORIGIN)
    assert disabled.status_code == 409
    assert disabled.json()["code"] == 40910


def test_ticket_fits_qrcode_scene_limit():
    """scene_str 上限 64 位：票据（含长 user_id）必须装得下。"""
    from app.services.wechat import issue_ticket, verify_ticket

    ticket = issue_ticket(12_345_678)
    assert len(ticket) <= 64
    assert verify_ticket(ticket) == 12_345_678


def test_expired_qrcode_scene_replies_hint(client, db: Session, wechat_env, push_env):
    """过期/非法 scene：回一条引导重新扫码的文本，不能静默成功。"""
    from app.services.wechat import REPLY_BIND_EXPIRED

    response = _post_event(
        client, _event_xml(event="SCAN", openid="o_late", event_key="ticket.1.1.invalid")
    )
    assert response.status_code == 200
    assert REPLY_BIND_EXPIRED in response.text
    assert db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == 1)) is None


def test_invalid_pagepath_falls_back_to_send_without_miniprogram(
    client, db: Session, wechat_env, monkeypatch
):
    """40165 invalid weapp pagepath：降级为不带跳转再发一次，提醒不能丢。"""
    from app.services.wechat import WechatApiError

    calls: list[dict] = []

    def _fake_send(body: dict) -> dict:
        calls.append(body)
        if len(calls) == 1:
            raise WechatApiError(40165, "invalid weapp pagepath")
        return {"errcode": 0, "msgid": 1}

    monkeypatch.setattr(wechat_notify, "send_template_message", _fake_send)
    order = _create_order(client, _order_payload(wechat_env["store_id"]))
    wechat_service.drain_pending(db)

    assert len(calls) == 2
    assert "miniprogram" in calls[0]
    assert calls[0]["miniprogram"]["pagepath"] == (
        f"pages/order/detail/index?id={order['id']}&mode=ops"
    )
    assert "miniprogram" not in calls[1]
    row = _bound_notification(db, order["id"], wechat_env["follow_up_id"])
    assert row.status == wechat_notify.STATUS_SENT
    assert "40165" in (row.error_msg or "")
