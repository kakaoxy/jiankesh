from fastapi import APIRouter

from app.schemas.health import HealthResponse

router = APIRouter()


@router.get("/health", response_model=HealthResponse, summary="健康检查")
def health() -> HealthResponse:
    # 契约：仅返回 status，不查库、不泄露版本与环境。
    return HealthResponse(status="ok")
