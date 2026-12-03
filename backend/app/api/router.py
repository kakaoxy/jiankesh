from fastapi import APIRouter

from app.api.routes import audit, auth, health, metrics, roles, users

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(roles.router)
api_router.include_router(audit.router)
# /metrics 挂在根路径（不属于 /api/v1 业务契约），此处单独导出给 main.py 挂载。
metrics_router = metrics.router
