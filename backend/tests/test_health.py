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
    # 契约变更（2026-12-17 用户要求）：未命中路由的错误文案由英文 "Not Found"
    # 统一为中文「接口不存在」，状态码与错误体形状（code/message/request_id）不变。
    assert body["message"] == "接口不存在"
    assert body["request_id"]
