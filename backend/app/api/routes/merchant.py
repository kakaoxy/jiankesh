"""商户门店与经纪人路由：只做参数/权限/响应，业务在 services.merchant（spec 003 §6）。"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_permission
from app.core.db import get_db
from app.schemas.merchant import (
    DeleteAgentResponse,
    DeleteStoreResponse,
    MerchantAgentCreate,
    MerchantAgentFilter,
    MerchantAgentResponse,
    MerchantAgentStats,
    MerchantAgentUpdate,
    MerchantOwnerOption,
    MerchantStoreCreate,
    MerchantStoreFilter,
    MerchantStoreOption,
    MerchantStoreResponse,
    MerchantStoreStats,
    MerchantStoreUpdate,
    PaginatedMerchantAgents,
    PaginatedMerchantStores,
)
from app.services.merchant import commands, exports, queries

router = APIRouter(prefix="/merchant", tags=["merchant"])

DbDep = Annotated[Session, Depends(get_db)]

STORE_VIEW = [Depends(require_permission("merchant.store.view"))]
STORE_CREATE = [Depends(require_permission("merchant.store.create"))]
STORE_UPDATE = [Depends(require_permission("merchant.store.update"))]
STORE_DELETE = [Depends(require_permission("merchant.store.delete"))]
STORE_EXPORT = [Depends(require_permission("merchant.store.export"))]
AGENT_VIEW = [Depends(require_permission("merchant.agent.view"))]
AGENT_CREATE = [Depends(require_permission("merchant.agent.create"))]
AGENT_UPDATE = [Depends(require_permission("merchant.agent.update"))]
AGENT_DELETE = [Depends(require_permission("merchant.agent.delete"))]
AGENT_EXPORT = [Depends(require_permission("merchant.agent.export"))]
OPTIONS_VIEW = [Depends(require_permission("merchant.store.view", "merchant.agent.view"))]

KeywordQuery = Annotated[str | None, Query(max_length=64)]
StatusQuery = Literal["all", "active", "disabled"]


def _store_filter(
    keyword: str | None = None,
    owner_id: int | None = None,
    district: str | None = None,
    status: StatusQuery = "all",
    missing_agents: bool = False,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> MerchantStoreFilter:
    return MerchantStoreFilter(
        keyword=keyword,
        owner_id=owner_id,
        district=district,
        status=status,
        missing_agents=missing_agents,
        page=page,
        page_size=page_size,
    )


def _agent_filter(
    keyword: str | None = None,
    store_id: int | None = None,
    owner_id: int | None = None,
    status: StatusQuery = "all",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> MerchantAgentFilter:
    return MerchantAgentFilter(
        keyword=keyword,
        store_id=store_id,
        owner_id=owner_id,
        status=status,
        page=page,
        page_size=page_size,
    )


StoreFilterDep = Annotated[MerchantStoreFilter, Depends(_store_filter)]
AgentFilterDep = Annotated[MerchantAgentFilter, Depends(_agent_filter)]


# --- 静态路径必须先于 /{store_id} 注册 -------------------------------------------------


@router.get("/stores/stats", response_model=MerchantStoreStats, dependencies=STORE_VIEW)
def get_store_stats(current: CurrentUserDep, db: DbDep) -> MerchantStoreStats:
    return queries.store_stats(db, current)


@router.get("/stores/options", response_model=list[MerchantStoreOption], dependencies=OPTIONS_VIEW)
def get_store_options(
    current: CurrentUserDep,
    db: DbDep,
    status: StatusQuery = "all",
) -> list[MerchantStoreOption]:
    return queries.store_options(db, current, only_active=status == "active")


@router.get("/stores/export", dependencies=STORE_EXPORT)
def export_stores(current: CurrentUserDep, db: DbDep, filters: StoreFilterDep) -> Response:
    content, rows, filename = exports.export_stores(db, current, filters)
    return Response(
        content=("\ufeff" + content).encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Rows": str(rows),
        },
    )


@router.get("/stores", response_model=PaginatedMerchantStores, dependencies=STORE_VIEW)
def list_stores(
    current: CurrentUserDep, db: DbDep, filters: StoreFilterDep
) -> PaginatedMerchantStores:
    return queries.list_stores(db, current, filters)


@router.post(
    "/stores",
    response_model=MerchantStoreResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=STORE_CREATE,
)
def create_store(
    payload: MerchantStoreCreate,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> MerchantStoreResponse:
    return commands.create_store(db, request, current, payload)


@router.get("/stores/{store_id}", response_model=MerchantStoreResponse, dependencies=STORE_VIEW)
def get_store(store_id: int, current: CurrentUserDep, db: DbDep) -> MerchantStoreResponse:
    return queries.get_store(db, current, store_id)


@router.patch("/stores/{store_id}", response_model=MerchantStoreResponse, dependencies=STORE_UPDATE)
def update_store(
    store_id: int,
    payload: MerchantStoreUpdate,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> MerchantStoreResponse:
    return commands.update_store(db, request, current, store_id, payload)


@router.delete("/stores/{store_id}", response_model=DeleteStoreResponse, dependencies=STORE_DELETE)
def delete_store(
    store_id: int, request: Request, current: CurrentUserDep, db: DbDep
) -> DeleteStoreResponse:
    return commands.delete_store(db, request, current, store_id)


# --- 经纪人 ---------------------------------------------------------------------------


@router.get("/agents/stats", response_model=MerchantAgentStats, dependencies=AGENT_VIEW)
def get_agent_stats(current: CurrentUserDep, db: DbDep) -> MerchantAgentStats:
    return queries.agent_stats(db, current)


@router.get("/agents/export", dependencies=AGENT_EXPORT)
def export_agents(current: CurrentUserDep, db: DbDep, filters: AgentFilterDep) -> Response:
    content, rows, filename = exports.export_agents(db, current, filters)
    return Response(
        content=("\ufeff" + content).encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Rows": str(rows),
        },
    )


@router.get("/agents", response_model=PaginatedMerchantAgents, dependencies=AGENT_VIEW)
def list_agents(
    current: CurrentUserDep, db: DbDep, filters: AgentFilterDep
) -> PaginatedMerchantAgents:
    return queries.list_agents(db, current, filters)


@router.post(
    "/agents",
    response_model=MerchantAgentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=AGENT_CREATE,
)
def create_agent(
    payload: MerchantAgentCreate,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> MerchantAgentResponse:
    return commands.create_agent(db, request, current, payload)


@router.get("/agents/{agent_id}", response_model=MerchantAgentResponse, dependencies=AGENT_VIEW)
def get_agent(agent_id: int, current: CurrentUserDep, db: DbDep) -> MerchantAgentResponse:
    reveal = "merchant.agent.update" in current.permissions
    return queries.get_agent(db, current, agent_id, reveal_phone=reveal)


@router.patch("/agents/{agent_id}", response_model=MerchantAgentResponse, dependencies=AGENT_UPDATE)
def update_agent(
    agent_id: int,
    payload: MerchantAgentUpdate,
    request: Request,
    current: CurrentUserDep,
    db: DbDep,
) -> MerchantAgentResponse:
    return commands.update_agent(db, request, current, agent_id, payload)


@router.delete("/agents/{agent_id}", response_model=DeleteAgentResponse, dependencies=AGENT_DELETE)
def delete_agent(
    agent_id: int, request: Request, current: CurrentUserDep, db: DbDep
) -> DeleteAgentResponse:
    commands.delete_agent(db, request, current, agent_id)
    return DeleteAgentResponse(id=agent_id)


# --- 销售选项 -------------------------------------------------------------------------


@router.get("/owners", response_model=list[MerchantOwnerOption], dependencies=OPTIONS_VIEW)
def list_owners(current: CurrentUserDep, db: DbDep) -> list[MerchantOwnerOption]:
    return queries.owner_options(db, current)
