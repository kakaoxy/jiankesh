"""结构化日志与进程指标（06-验收与发布.md §5.2 S6-S07、§8.3 ⑩）。"""

import json
import logging

import pytest
from fastapi.testclient import TestClient

from app.core import metrics
from app.core.config import settings
from app.core.logging import JsonFormatter

ORIGIN = {"origin": settings.app_origin}


def test_json_formatter_emits_single_line_with_request_fields() -> None:
    record = logging.LogRecord(
        "app.core.middleware", logging.INFO, __file__, 1, "请求完成", (), None
    )
    record.request_id = "req_abc"
    record.method = "GET"
    record.route = "/api/v1/users"
    record.status = 500
    record.duration_ms = 12.5
    record.code = 50000

    line = JsonFormatter().format(record)
    assert "\n" not in line
    payload = json.loads(line)
    assert payload["level"] == "INFO"
    assert payload["message"] == "请求完成"
    assert payload["request_id"] == "req_abc"
    assert payload["route"] == "/api/v1/users"
    assert payload["status"] == 500
    assert payload["code"] == 50000


def test_json_formatter_escapes_user_input_newlines() -> None:
    """用户输入里的换行必须被 JSON 转义，不能伪造出第二条日志行。"""
    record = logging.LogRecord("app", logging.WARNING, __file__, 1, "拒绝跨站写请求", (), None)
    record.origin = "http://evil.test\ninjected"
    line = JsonFormatter().format(record)
    assert line.count("\n") == 0
    assert json.loads(line)["origin"] == "http://evil.test\ninjected"


def test_request_log_carries_request_id_and_status(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO, logger="app.core.middleware"):
        response = client.get("/api/v1/health", headers={"x-request-id": "req_from_client"})
    assert response.status_code == 200
    record = next(item for item in caplog.records if item.name == "app.core.middleware")
    assert record.request_id == "req_from_client"
    assert record.route == "/api/v1/health"
    assert record.status == 200
    assert record.code == 0


def test_request_log_records_business_code(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO, logger="app.core.middleware"):
        response = client.post(
            "/api/v1/auth/login",
            json={"account": "admin", "password": "wrong-password"},
            headers=ORIGIN,
        )
    assert response.status_code == 401
    record = next(item for item in caplog.records if item.name == "app.core.middleware")
    assert record.status == 401
    assert record.code == 40102


def test_metrics_hidden_when_token_unset(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "metrics_token", "")
    response = client.get("/metrics")
    assert response.status_code == 404


def test_metrics_requires_token(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "metrics_token", "s3cret")
    assert client.get("/metrics").status_code == 401
    assert client.get("/metrics", headers={"authorization": "Bearer nope"}).status_code == 401


def test_metrics_renders_prometheus_text(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "metrics_token", "s3cret")
    metrics.reset()
    metrics.incr(metrics.LOGIN_FAILED, 3)
    response = client.get("/metrics", headers={"authorization": "Bearer s3cret"})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    assert "# TYPE login_failed_total counter" in response.text
    assert "login_failed_total 3" in response.text
    assert "http_5xx_total 0" in response.text


def test_login_failure_increments_counter(client: TestClient) -> None:
    metrics.reset()
    client.post(
        "/api/v1/auth/login",
        json={"account": "admin", "password": "wrong-password"},
        headers=ORIGIN,
    )
    assert metrics.snapshot()[metrics.LOGIN_FAILED] >= 1
