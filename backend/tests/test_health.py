from fastapi.testclient import TestClient


def test_health(client: TestClient) -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    # 契约：仅返回 status，不泄露版本与环境。
    assert response.json() == {"status": "ok"}


def test_not_found_uses_error_shape(client: TestClient) -> None:
    response = client.get("/api/v1/not-exists")

    assert response.status_code == 404
    body = response.json()
    assert body["code"] == 40400
    assert body["message"] == "Not Found"
    assert body["request_id"]
