from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"]
    assert body["version"] == "0.1.0"


def test_not_found_uses_error_shape() -> None:
    response = client.get("/api/v1/not-exists")

    assert response.status_code == 404
    assert response.json() == {"code": 40400, "message": "Not Found"}
