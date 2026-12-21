from fastapi import APIRouter

from app.api.routes import (
    audit,
    auth,
    banks,
    contract_tool,
    finance,
    finance_imports,
    health,
    loan_officers,
    merchant,
    metrics,
    orders,
    performance,
    roles,
    users,
    wechat,
    workbench,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(roles.router)
api_router.include_router(audit.router)
api_router.include_router(banks.router)
api_router.include_router(loan_officers.router)
api_router.include_router(merchant.router)
api_router.include_router(orders.router)
api_router.include_router(finance.router)
api_router.include_router(finance_imports.router)
api_router.include_router(performance.router)
api_router.include_router(wechat.router)
api_router.include_router(workbench.router)
api_router.include_router(contract_tool.router)
# /metrics 挂在根路径（不属于 /api/v1 业务契约），此处单独导出给 main.py 挂载。
metrics_router = metrics.router
