"""阶段 5 操作日志：查询 / 统计 / 详情 / 导出 / 保留期 / 权限（规格 §7.4）。"""

from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.core.audit_actions import AUDIT_ACTIONS
from app.core.config import settings
from app.core.security import hash_password
from app.models import (
    AuditExportTask,
    AuditLog,
    RolePermission,
    User,
    UserRole,
)
from app.services.audit import exports as export_service
from app.services.audit import sanitize_snapshot, write_audit
from app.services.audit.common import SHANGHAI
from tests.conftest import TestingSessionLocal

ORIGIN = {"origin": "http://localhost:3000"}
LOGIN = "/api/v1/auth/login"
AUDIT = "/api/v1/audit-logs"


def _login(client: TestClient, account: str = "admin", password: str = "Admin@12345") -> None:
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


def _admin_ready(db: Session) -> None:
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()


def _clean_logs(db: Session) -> None:
    """清空审计表，让断言不受登录审计干扰。"""
    db.execute(delete(AuditLog))
    db.commit()


def _add_auditor(db: Session) -> User:
    """非 admin 但具备 system.audit.view 的用户，用于验证 IP 脱敏。"""
    db.add(RolePermission(role_id=2, permission_key="system.audit.view"))
    db.add(RolePermission(role_id=2, permission_key="system.audit.export"))
    user = User(
        id=3,
        name="王五",
        account="auditor",
        phone="13700000002",
        password_hash=hash_password("Auditor@12345"),
        department_id=1,
        status="active",
        must_change_password=False,
    )
    db.add(user)
    db.flush()
    db.add(UserRole(user_id=3, role_id=2))
    db.commit()
    return user


def _seed_log(
    db: Session,
    *,
    occurred_at: datetime,
    action_code: str = "user.create",
    actor_id: int | None = 1,
    actor_name: str | None = "陈知行",
    sensitive: bool | None = None,
    result: str = "success",
    object_id: str | None = "37",
    object_name: str | None = "韩沐阳（hanmuyang）",
    ip: str = "10.20.14.6",
    detail_summary: str | None = "创建用户",
    request_id: str = "req_test_0001",
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> AuditLog:
    meta = AUDIT_ACTIONS[action_code]
    log = AuditLog(
        occurred_at=occurred_at,
        actor_id=actor_id,
        actor_name=actor_name,
        module=meta.module,
        action=meta.label,
        action_code=action_code,
        sensitive=meta.sensitive if sensitive is None else sensitive,
        object_type="user",
        object_id=object_id,
        object_name=object_name,
        ip=ip,
        user_agent="pytest-agent",
        result=result,
        failure_reason="密码错误" if result == "failure" else None,
        detail_summary=detail_summary,
        request_id=request_id,
        before_json=before,
        after_json=after,
    )
    db.add(log)
    db.commit()
    return log


def _now() -> datetime:
    return datetime.now(UTC)


def _days_ago(days: int, *, hour: int = 12) -> datetime:
    local = datetime.now(SHANGHAI) - timedelta(days=days)
    return local.replace(hour=hour, minute=0, second=0, microsecond=0)


def _today_ts(minutes: int = 1) -> datetime:
    """今天（上海）内且不晚于现在的时刻；刚过零点时收缩到已过去的区间中点。"""
    now = _now()
    day_start = now.astimezone(SHANGHAI).replace(hour=0, minute=0, second=0, microsecond=0)
    candidate = day_start + timedelta(minutes=minutes)
    if candidate > now:
        candidate = day_start + (now - day_start) / 2
    return candidate.astimezone(UTC)


def _yesterday_same_window_ts() -> datetime:
    """昨日 00:00 至「昨日同一时刻」窗口内的时刻（统计对比窗口）。"""
    now = _now()
    day_start = now.astimezone(SHANGHAI).replace(hour=0, minute=0, second=0, microsecond=0)
    window_start = day_start - timedelta(days=1)
    window_end = now - timedelta(days=1)
    candidate = window_start + timedelta(minutes=1)
    if candidate > window_end:
        candidate = window_start + (window_end - window_start) / 2
    return candidate.astimezone(UTC)


@pytest.fixture
def admin_client(client: TestClient, db: Session) -> TestClient:
    _admin_ready(db)
    _login(client)
    return client


@pytest.fixture
def export_db(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    """后台任务必须写测试库：把导出模块的 SessionLocal 指到测试引擎。"""
    factory = sessionmaker(bind=db.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(export_service, "SessionLocal", factory)


@pytest.fixture(autouse=True)
def _export_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(settings, "audit_export_dir", str(tmp_path))
    return tmp_path


# ---------- 列表：时间窗与筛选 ----------


def test_list_default_window_is_last_seven_days(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0))
    _seed_log(db, occurred_at=_days_ago(6))
    _seed_log(db, occurred_at=_days_ago(7))

    body = admin_client.get(AUDIT).json()

    assert body["total"] == 2
    assert body["page"] == 1
    assert body["page_size"] == 9


def test_list_range_over_180_days_rejected(admin_client: TestClient) -> None:
    today = datetime.now(SHANGHAI).date()
    response = admin_client.get(
        AUDIT,
        params={"from": (today - timedelta(days=180)).isoformat(), "to": today.isoformat()},
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42201
    assert response.json()["message"] == "时间范围不能超过 180 天"


def test_list_range_reversed_rejected(admin_client: TestClient) -> None:
    today = datetime.now(SHANGHAI).date()
    response = admin_client.get(
        AUDIT,
        params={"from": today.isoformat(), "to": (today - timedelta(days=1)).isoformat()},
    )
    assert response.status_code == 422
    assert response.json()["code"] == 42201
    assert response.json()["message"] == "开始日期不能晚于结束日期"


def test_list_accepts_full_180_day_span(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    today = datetime.now(SHANGHAI).date()
    _seed_log(db, occurred_at=_days_ago(150))
    response = admin_client.get(
        AUDIT,
        params={"from": (today - timedelta(days=179)).isoformat(), "to": today.isoformat()},
    )
    assert response.status_code == 200
    assert response.json()["total"] == 1


def test_list_operator_matches_actor_name(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0), actor_id=1, actor_name="陈知行")
    _seed_log(db, occurred_at=_days_ago(0), actor_id=2, actor_name="李四")

    body = admin_client.get(AUDIT, params={"operator": "陈知"}).json()

    assert body["total"] == 1
    assert body["items"][0]["actor"]["name"] == "陈知行"


def test_list_operator_matches_account(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0), actor_id=2, actor_name="李四")

    body = admin_client.get(AUDIT, params={"operator": "view"}).json()

    assert body["total"] == 1
    assert body["items"][0]["actor"]["account"] == "viewer"


def test_list_operator_system_matches_null_actor(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(
        db,
        occurred_at=_days_ago(0),
        action_code="auth.login_failed",
        actor_id=None,
        actor_name=None,
        result="failure",
    )
    _seed_log(db, occurred_at=_days_ago(0), actor_id=1, actor_name="陈知行")

    body = admin_client.get(AUDIT, params={"operator": "系统"}).json()

    assert body["total"] == 1
    assert body["items"][0]["actor"] is None


def test_list_invalid_module_rejected(admin_client: TestClient) -> None:
    response = admin_client.get(AUDIT, params={"module": "不存在的模块"})
    assert response.status_code == 422
    assert response.json()["code"] == 42201
    assert response.json()["message"] == "模块不合法"


def test_list_invalid_action_rejected(admin_client: TestClient) -> None:
    response = admin_client.get(AUDIT, params={"action": "not.exists"})
    assert response.status_code == 422
    assert response.json()["code"] == 42201
    assert response.json()["message"] == "动作不合法"


def test_list_object_fuzzy_matches_name_and_id(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0), object_id="37", object_name="韩沐阳（hanmuyang）")
    _seed_log(db, occurred_at=_days_ago(0), object_id="JK202612006", object_name="订单")

    assert admin_client.get(AUDIT, params={"object": "hanmuyang"}).json()["total"] == 1
    assert admin_client.get(AUDIT, params={"object": "JK2026"}).json()["total"] == 1


def test_list_pagination_out_of_range_keeps_total(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    for index in range(3):
        _seed_log(db, occurred_at=_days_ago(0), object_id=str(index))

    body = admin_client.get(AUDIT, params={"page": 5}).json()

    assert body["items"] == []
    assert body["total"] == 3
    assert body["page"] == 5


def test_list_page_size_capped_at_100(admin_client: TestClient) -> None:
    body = admin_client.get(AUDIT, params={"page_size": 500}).json()
    assert body["page_size"] == 100


def test_list_order_stable_for_same_occurred_at(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    moment = _days_ago(0)
    first = _seed_log(db, occurred_at=moment, object_id="A")
    second = _seed_log(db, occurred_at=moment, object_id="B")

    ids = [item["id"] for item in admin_client.get(AUDIT).json()["items"]]

    assert ids == [second.id, first.id]


# ---------- 统计 ----------


def test_stats_today_counts_and_delta(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_today_ts(1))
    _seed_log(db, occurred_at=_today_ts(2))
    _seed_log(db, occurred_at=_yesterday_same_window_ts())

    body = admin_client.get(f"{AUDIT}/stats", params={"range": "today"}).json()

    assert body["today_operations"] == 2
    assert body["today_delta_percent"] == 100


def test_stats_delta_null_when_yesterday_zero(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_today_ts(1))

    body = admin_client.get(f"{AUDIT}/stats", params={"range": "today"}).json()

    assert body["today_operations"] == 1
    assert body["today_delta_percent"] is None


def test_stats_sensitive_and_failed(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_today_ts(1), action_code="user.disable")
    _seed_log(
        db,
        occurred_at=_today_ts(2),
        action_code="auth.login_failed",
        result="failure",
    )
    _seed_log(db, occurred_at=_days_ago(3), action_code="user.reset_password")

    body = admin_client.get(f"{AUDIT}/stats", params={"range": "today"}).json()

    assert body["sensitive_today"] == 1
    assert body["sensitive_7d"] == 2
    assert body["failed_today"] == 1


def test_stats_rejects_unsupported_range(admin_client: TestClient) -> None:
    response = admin_client.get(f"{AUDIT}/stats", params={"range": "7d"})
    assert response.status_code == 422
    assert response.json()["code"] == 42201
    assert response.json()["message"] == "不支持的时间范围"


def test_stats_excludes_logs_beyond_retention(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_now() - timedelta(days=200), action_code="user.disable")

    body = admin_client.get(f"{AUDIT}/stats", params={"range": "today"}).json()

    assert body["today_operations"] == 0
    assert body["sensitive_7d"] == 0


# ---------- 字典 ----------


def test_options_returns_modules_and_actions(admin_client: TestClient) -> None:
    body = admin_client.get(f"{AUDIT}/options").json()

    assert body["modules"] == [
        "用户管理",
        "角色权限",
        "按揭订单",
        "财务订单",
        "系统管理",
        "报单预约",
        "基础数据",
    ]
    assert len(body["actions"]) == len(AUDIT_ACTIONS)
    codes = {item["code"] for item in body["actions"]}
    assert {"user.disable", "audit.export", "bank.policy.update"} <= codes
    disable = next(item for item in body["actions"] if item["code"] == "user.disable")
    assert disable == {
        "code": "user.disable",
        "label": "停用账号",
        "sensitive": True,
        "module": "用户管理",
    }


# ---------- IP 脱敏 ----------


def test_ip_visible_for_admin_in_list(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0), ip="10.20.14.6")

    item = admin_client.get(AUDIT).json()["items"][0]

    assert item["ip"] == "10.20.14.6"


def test_ip_masked_for_non_admin_in_list(client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _add_auditor(db)
    _seed_log(db, occurred_at=_days_ago(0), ip="10.20.14.6")
    _login(client, "auditor", "Auditor@12345")

    item = client.get(AUDIT).json()["items"][0]

    assert item["ip"] is None


def test_ip_masked_for_non_admin_in_detail(client: TestClient, db: Session) -> None:
    _clean_logs(db)
    _add_auditor(db)
    log = _seed_log(db, occurred_at=_days_ago(0), ip="10.20.14.6")
    _login(client, "auditor", "Auditor@12345")

    body = client.get(f"{AUDIT}/{log.id}").json()

    assert body["ip"] is None


def test_ip_visible_for_admin_in_detail(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    log = _seed_log(db, occurred_at=_days_ago(0), ip="10.20.14.6")

    body = admin_client.get(f"{AUDIT}/{log.id}").json()

    assert body["ip"] == "10.20.14.6"


# ---------- 详情 ----------


def test_detail_404_for_missing_log(admin_client: TestClient) -> None:
    response = admin_client.get(f"{AUDIT}/999999")
    assert response.status_code == 404
    assert response.json()["code"] == 40401
    assert response.json()["message"] == "日志不存在或已过保留期"


def test_detail_404_for_expired_log(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    log = _seed_log(db, occurred_at=_now() - timedelta(days=200))

    response = admin_client.get(f"{AUDIT}/{log.id}")

    assert response.status_code == 404
    assert response.json()["code"] == 40401


def test_detail_field_labels_and_sanitized_snapshots(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    log = _seed_log(
        db,
        occurred_at=_days_ago(0),
        action_code="user.update",
        before={"name": "李四", "phone": "139****0001"},
        after={"name": "李四改", "status": "disabled", "custom_key": 1},
    )

    body = admin_client.get(f"{AUDIT}/{log.id}").json()

    assert body["field_labels"] == {
        "name": "姓名",
        "phone": "手机号",
        "status": "状态",
        "custom_key": "custom_key",
    }
    assert body["before_json"] == {"name": "李四", "phone": "***"}
    assert body["after_json"]["status"] == "disabled"


def test_sanitize_snapshot_is_idempotent() -> None:
    payload = {
        "password": "x",
        "Phone": "13900000000",
        "nested": {"bank_card": "6222", "token": "t", "keep": "v"},
        "items": [{"id_card": "110"}],
        "account": "chenzx",
    }

    once = sanitize_snapshot(payload)
    twice = sanitize_snapshot(once)

    assert once == twice
    assert once == {
        "password": "***",
        "Phone": "***",
        "nested": {"bank_card": "***", "token": "***", "keep": "v"},
        "items": [{"id_card": "***"}],
        "account": "chenzx",
    }
    assert sanitize_snapshot(None) is None


def test_write_audit_unknown_action_falls_back(db: Session) -> None:
    _clean_logs(db)
    write_audit(
        db,
        actor=None,
        module=None,
        action_code="unknown.action",
        result="success",
        detail_summary="未知动作",
    )
    db.commit()

    log = db.scalar(select(AuditLog).where(AuditLog.action_code == "unknown.action"))

    assert log is not None
    assert log.action == "unknown.action"
    assert log.module == "系统管理"
    assert log.sensitive is False
    assert log.ip == "system"
    assert log.request_id == "-"
    assert log.user_agent is None


# ---------- 导出 ----------


def test_export_returns_202_and_completes(
    admin_client: TestClient, db: Session, export_db: None
) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0))

    response = admin_client.post(f"{AUDIT}/export", json={}, headers=ORIGIN)

    assert response.status_code == 202
    task_id = response.json()["task_id"]
    task = admin_client.get(f"{AUDIT}/export/{task_id}").json()
    assert task["status"] == "completed"
    assert task["download_url"] == f"/api/v1/audit-logs/export/{task_id}/download"


def test_export_csv_content(admin_client: TestClient, db: Session, export_db: None) -> None:
    _clean_logs(db)
    _seed_log(
        db,
        occurred_at=_days_ago(0),
        object_id="37",
        object_name="=1+1",
        detail_summary="第一行\n第二行",
        ip="10.20.14.6",
    )

    task_id = admin_client.post(f"{AUDIT}/export", json={}, headers=ORIGIN).json()["task_id"]
    download = admin_client.get(f"{AUDIT}/export/{task_id}/download")

    assert download.status_code == 200
    assert download.headers["content-type"].startswith("text/csv")
    raw = download.content
    assert raw.startswith(b"\xef\xbb\xbf")
    text = raw.decode("utf-8-sig")
    lines = text.splitlines()
    assert lines[0] == "日志ID,操作时间,操作人,模块,动作,对象,IP,结果,详情摘要"
    assert len(lines[0].split(",")) == 9
    assert "'=1+1" in text
    assert "第一行 第二行" in text
    assert "10.20.14.6" in text


def test_export_rejects_too_many_rows(
    admin_client: TestClient,
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0))
    _seed_log(db, occurred_at=_days_ago(1))
    monkeypatch.setattr(settings, "audit_export_max_rows", 1)

    response = admin_client.post(f"{AUDIT}/export", json={}, headers=ORIGIN)

    assert response.status_code == 422
    assert response.json()["code"] == 42202
    assert response.json()["message"] == "导出数据量过大，请缩小时间范围"


def test_export_rejects_when_three_tasks_running(admin_client: TestClient, db: Session) -> None:
    _clean_logs(db)
    now = _now()
    for _ in range(3):
        db.add(
            AuditExportTask(
                user_id=1,
                filters_json={},
                status="pending",
                expires_at=now + timedelta(days=7),
            )
        )
    db.commit()

    response = admin_client.post(f"{AUDIT}/export", json={}, headers=ORIGIN)

    assert response.status_code == 429
    assert response.json()["code"] == 42901
    assert response.json()["message"] == "导出任务过多，请稍后再试"


def test_export_task_of_other_user_404(admin_client: TestClient, db: Session) -> None:
    now = _now()
    task = AuditExportTask(
        user_id=2, filters_json={}, status="pending", expires_at=now + timedelta(days=7)
    )
    db.add(task)
    db.commit()

    response = admin_client.get(f"{AUDIT}/export/{task.id}")

    assert response.status_code == 404
    assert response.json()["code"] == 40401
    assert response.json()["message"] == "导出任务不存在"


def test_download_expired_410(
    admin_client: TestClient, db: Session, export_db: None, _export_dir: Path
) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0))
    task_id = admin_client.post(f"{AUDIT}/export", json={}, headers=ORIGIN).json()["task_id"]
    task = db.get(AuditExportTask, task_id)
    assert task is not None
    task.completed_at = _now() - timedelta(minutes=30)
    task.expires_at = _now() + timedelta(days=7)
    db.commit()

    response = admin_client.get(f"{AUDIT}/export/{task_id}/download")

    assert response.status_code == 410
    assert response.json()["code"] == 41001
    assert response.json()["message"] == "导出文件已过期，请重新导出"

    # 轮询接口与下载同一判定：过期后不再返回下载地址，前端据此提示重新导出（§3.8）。
    polled = admin_client.get(f"{AUDIT}/export/{task_id}")
    assert polled.status_code == 200
    assert polled.json()["status"] == "completed"
    assert polled.json()["download_url"] is None


def test_download_missing_file_404(
    admin_client: TestClient, db: Session, _export_dir: Path
) -> None:
    now = _now()
    task = AuditExportTask(
        user_id=1,
        filters_json={},
        status="completed",
        file_path=str(_export_dir / "not-exists.csv"),
        row_count=1,
        completed_at=now,
        expires_at=now + timedelta(days=7),
    )
    db.add(task)
    db.commit()

    response = admin_client.get(f"{AUDIT}/export/{task.id}/download")

    assert response.status_code == 404
    assert response.json()["code"] == 40401


def test_export_writes_audit_record(admin_client: TestClient, db: Session, export_db: None) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0))

    admin_client.post(f"{AUDIT}/export", json={}, headers=ORIGIN)

    audit = db.scalar(select(AuditLog).where(AuditLog.action_code == "audit.export"))
    assert audit is not None
    assert audit.module == "系统管理"
    assert audit.action == "导出日志"
    assert audit.detail_summary == "导出操作日志 1 行（近 7 天）"
    assert audit.object_name == "操作日志（近 7 天）"
    assert audit.actor_id == 1


def test_export_task_state_only_moves_forward(
    admin_client: TestClient, db: Session, export_db: None
) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0))
    task_id = admin_client.post(f"{AUDIT}/export", json={}, headers=ORIGIN).json()["task_id"]

    task = db.get(AuditExportTask, task_id)
    assert task is not None and task.status == "completed"
    path = Path(task.file_path or "")
    assert path.is_file()

    export_service.run_export_task(task_id)

    refreshed = db.get(AuditExportTask, task_id)
    assert refreshed is not None
    assert refreshed.status == "completed"


def test_cleanup_removes_expired_tasks(db: Session, _export_dir: Path, export_db: None) -> None:
    now = _now()
    expired_file = _export_dir / "audit_logs_20260101_0000_deadbeef.csv"
    expired_file.write_bytes(b"x")
    task = AuditExportTask(
        user_id=1,
        filters_json={},
        status="completed",
        file_path=str(expired_file),
        completed_at=now - timedelta(days=30),
        expires_at=now - timedelta(days=1),
    )
    db.add(task)
    db.commit()

    export_service.cleanup_audit_exports()

    with TestingSessionLocal() as check:
        assert check.get(AuditExportTask, task.id) is None
    assert not expired_file.exists()


# ---------- 权限 ----------


def test_audit_requires_login(client: TestClient) -> None:
    response = client.get(AUDIT)
    assert response.status_code == 401


def test_audit_requires_permission(client: TestClient, db: Session) -> None:
    _login(client, "viewer", "Viewer@12345")

    response = client.get(AUDIT)

    assert response.status_code == 403
    assert response.json()["code"] == 40301


def test_audit_export_requires_export_permission(client: TestClient, db: Session) -> None:
    db.add(RolePermission(role_id=2, permission_key="system.audit.view"))
    db.commit()
    _login(client, "viewer", "Viewer@12345")

    response = client.post(f"{AUDIT}/export", json={}, headers=ORIGIN)

    assert response.status_code == 403
    assert response.json()["code"] == 40301


# ---------- 保留期清理 ----------


def test_purge_expired_audit_logs(db: Session, export_db: None) -> None:
    _clean_logs(db)
    old = _seed_log(db, occurred_at=_now() - timedelta(days=200))
    fresh = _seed_log(db, occurred_at=_now() - timedelta(days=1))

    deleted = export_service.purge_expired_audit_logs()

    assert deleted == 1
    with TestingSessionLocal() as check:
        assert check.get(AuditLog, old.id) is None
        assert check.get(AuditLog, fresh.id) is not None


def test_export_filters_snapshot_roundtrip(
    admin_client: TestClient, db: Session, export_db: None
) -> None:
    _clean_logs(db)
    _seed_log(db, occurred_at=_days_ago(0), object_id="37")
    today = datetime.now(SHANGHAI).date()
    payload = {
        "from": (today - timedelta(days=2)).isoformat(),
        "to": today.isoformat(),
        "operator": "陈知行",
        "module": "用户管理",
        "action": "user.create",
        "object": "hanmuyang",
    }

    task_id = admin_client.post(f"{AUDIT}/export", json=payload, headers=ORIGIN).json()["task_id"]

    task = db.get(AuditExportTask, task_id)
    assert task is not None
    assert task.filters_json == {
        "from": payload["from"],
        "to": payload["to"],
        "operator": "陈知行",
        "module": "用户管理",
        "action": "user.create",
        "object": "hanmuyang",
    }
    assert task.status == "completed"
    assert task.row_count == 1


def test_export_request_validates_dates(admin_client: TestClient) -> None:
    response = admin_client.post(
        f"{AUDIT}/export",
        json={"from": "2026-13-01", "to": date.today().isoformat()},
        headers=ORIGIN,
    )
    assert response.status_code == 422


def test_export_task_not_found_returns_404(admin_client: TestClient) -> None:
    response = admin_client.get(f"{AUDIT}/export/{uuid4()}")
    assert response.status_code == 404
    assert response.json()["message"] == "导出任务不存在"
