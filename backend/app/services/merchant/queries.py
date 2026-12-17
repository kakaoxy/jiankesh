"""商户门店 / 经纪人只读查询（spec 003 §6.3–§6.14）。"""

from typing import Any

from sqlalchemy import Select, false, func, or_, select
from sqlalchemy.orm import Session

from app.core.db_ids import DB_BIGINT_MAX, is_valid_db_id
from app.models.merchant_agent import MerchantAgent
from app.models.merchant_store import MerchantStore
from app.models.role import Role, UserRole
from app.models.user import User
from app.schemas.merchant import (
    MerchantAgentFilter,
    MerchantAgentResponse,
    MerchantAgentStats,
    MerchantOwnerOption,
    MerchantStoreFilter,
    MerchantStoreOption,
    MerchantStoreResponse,
    MerchantStoreStats,
    MissingStoreRef,
    PaginatedMerchantAgents,
    PaginatedMerchantStores,
)
from app.services.auth import CurrentUser
from app.services.merchant.common import (
    agent_or_404,
    mask_agent_phone,
    scoped_owner_id,
    store_or_404,
)


def _like(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _counts_subquery() -> Any:
    """按门店聚合经纪人数；一次查询避免列表 N+1。"""
    return (
        select(
            MerchantAgent.store_id.label("store_id"),
            func.count().label("total"),
            func.count().filter(MerchantAgent.status == "active").label("active"),
        )
        .group_by(MerchantAgent.store_id)
        .subquery()
    )


def _scope_condition(current: CurrentUser) -> list[object]:
    owner_scope = scoped_owner_id(current)
    return [MerchantStore.owner_id == owner_scope] if owner_scope is not None else []


def _store_conditions(
    current: CurrentUser,
    filters: MerchantStoreFilter,
    counts: Any,
) -> list[object]:
    conditions: list[object] = list(_scope_condition(current))
    if filters.keyword:
        pattern = _like(filters.keyword)
        conditions.append(
            or_(
                MerchantStore.name.ilike(pattern, escape="\\"),
                MerchantStore.company.ilike(pattern, escape="\\"),
                MerchantStore.address.ilike(pattern, escape="\\"),
                User.name.ilike(pattern, escape="\\"),
            )
        )
    if filters.owner_id is not None:
        # 越界 int4 的筛选值不可能命中任何门店，按空结果过滤，避免绑定溢出 500。
        conditions.append(
            MerchantStore.owner_id == filters.owner_id
            if is_valid_db_id(filters.owner_id)
            else false()
        )
    if filters.district:
        conditions.append(MerchantStore.district == filters.district)
    if filters.status != "all":
        conditions.append(MerchantStore.status == filters.status)
    if filters.missing_agents:
        conditions.append(func.coalesce(counts.c.active, 0) == 0)
    return conditions


def _store_select(
    current: CurrentUser, filters: MerchantStoreFilter
) -> tuple[Select[tuple[MerchantStore, User | None, int, int]], Any]:
    counts = _counts_subquery()
    agent_total = func.coalesce(counts.c.total, 0)
    agent_active = func.coalesce(counts.c.active, 0)
    stmt = (
        select(MerchantStore, User, agent_total, agent_active)
        .outerjoin(User, User.id == MerchantStore.owner_id)
        .outerjoin(counts, counts.c.store_id == MerchantStore.id)
        .where(*_store_conditions(current, filters, counts))
    )
    return stmt, counts


def _store_out(
    store: MerchantStore, owner: User | None, agent_total: int, agent_active: int
) -> MerchantStoreResponse:
    return MerchantStoreResponse(
        id=store.id,
        name=store.name,
        company=store.company,
        district=store.district,
        area=store.area,
        address=store.address,
        invoice_title=store.invoice_title,
        status=store.status,
        owner_id=store.owner_id,
        owner_name=owner.name if owner else "—",
        owner_status=owner.status if owner else "disabled",
        remark=store.remark,
        agent_total=agent_total,
        agent_active=agent_active,
        agent_disabled=agent_total - agent_active,
        created_at=store.created_at,
        updated_at=store.updated_at,
    )


def list_stores(
    db: Session, current: CurrentUser, filters: MerchantStoreFilter
) -> PaginatedMerchantStores:
    stmt, _ = _store_select(current, filters)
    base = stmt.order_by(None)
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    offset = (filters.page - 1) * filters.page_size
    # 超大页码直接视为空页：避免 OFFSET 绑定超出 PostgreSQL BIGINT 触发 500。
    rows = (
        db.execute(
            stmt.order_by(MerchantStore.updated_at.desc(), MerchantStore.id.desc())
            .limit(filters.page_size)
            .offset(offset)
        ).all()
        if offset <= DB_BIGINT_MAX
        else []
    )
    return PaginatedMerchantStores(
        items=[_store_out(*row) for row in rows],
        total=total,
        page=filters.page,
        page_size=filters.page_size,
    )


def iter_stores(
    db: Session, current: CurrentUser, filters: MerchantStoreFilter
) -> list[MerchantStoreResponse]:
    """导出用：同筛选条件不分页。"""
    stmt, _ = _store_select(current, filters)
    rows = db.execute(stmt.order_by(MerchantStore.updated_at.desc(), MerchantStore.id.desc())).all()
    return [_store_out(*row) for row in rows]


def store_stats(db: Session, current: CurrentUser) -> MerchantStoreStats:
    scope = _scope_condition(current)
    totals = db.execute(
        select(
            func.count(MerchantStore.id),
            func.count().filter(MerchantStore.status == "active"),
            func.count().filter(MerchantStore.status == "disabled"),
            func.count(func.distinct(MerchantStore.owner_id)),
            func.max(MerchantStore.updated_at),
        )
        .select_from(MerchantStore)
        .where(*scope)
    ).one()

    agent_scope = [MerchantAgent.store_id == MerchantStore.id, *scope]
    agents = db.execute(
        select(
            func.count(MerchantAgent.id),
            func.count().filter(MerchantAgent.status == "active"),
            func.count().filter(MerchantAgent.status == "disabled"),
        )
        .select_from(MerchantAgent)
        .join(MerchantStore, MerchantStore.id == MerchantAgent.store_id)
        .where(*agent_scope)
    ).one()

    missing = _missing_stores(db, current)
    districts = db.execute(
        select(MerchantStore.district)
        .where(
            MerchantStore.district.is_not(None),
            MerchantStore.district != "",
            *scope,
        )
        .distinct()
        .order_by(MerchantStore.district)
    ).scalars()

    return MerchantStoreStats(
        store_total=totals[0] or 0,
        store_active=totals[1] or 0,
        store_disabled=totals[2] or 0,
        agent_total=agents[0] or 0,
        agent_active=agents[1] or 0,
        agent_disabled=agents[2] or 0,
        owner_count=totals[3] or 0,
        missing_agent_store_count=len(missing),
        missing_stores=missing,
        districts=list(districts),
        updated_at=totals[4],
    )


def _missing_stores(db: Session, current: CurrentUser) -> list[MissingStoreRef]:
    """待补经纪人 = 无启用经纪人的门店（含停用门店，设计稿口径）。"""
    counts = _counts_subquery()
    active = func.coalesce(counts.c.active, 0)
    rows = db.execute(
        select(MerchantStore, User)
        .outerjoin(User, User.id == MerchantStore.owner_id)
        .outerjoin(counts, counts.c.store_id == MerchantStore.id)
        .where(active == 0, *_scope_condition(current))
        .order_by(MerchantStore.id)
    ).all()
    return [
        MissingStoreRef(
            id=store.id,
            name=store.name,
            status=store.status,
            owner_name=owner.name if owner else "—",
        )
        for store, owner in rows
    ]


def get_store(db: Session, current: CurrentUser, store_id: int) -> MerchantStoreResponse:
    store = store_or_404(db, current, store_id)
    owner = db.get(User, store.owner_id)
    agent_total, agent_active = db.execute(
        select(
            func.count(MerchantAgent.id),
            func.count().filter(MerchantAgent.status == "active"),
        ).where(MerchantAgent.store_id == store.id)
    ).one()
    return _store_out(store, owner, agent_total or 0, agent_active or 0)


def store_options(
    db: Session, current: CurrentUser, only_active: bool = False
) -> list[MerchantStoreOption]:
    counts = _counts_subquery()
    agent_total = func.coalesce(counts.c.total, 0)
    agent_active = func.coalesce(counts.c.active, 0)
    stmt = (
        select(MerchantStore, User, agent_total, agent_active)
        .outerjoin(User, User.id == MerchantStore.owner_id)
        .outerjoin(counts, counts.c.store_id == MerchantStore.id)
        .where(*_scope_condition(current))
        .order_by(MerchantStore.name, MerchantStore.id)
    )
    if only_active:
        stmt = stmt.where(MerchantStore.status == "active")
    rows = db.execute(stmt).all()
    return [
        MerchantStoreOption(
            id=store.id,
            name=store.name,
            owner_id=store.owner_id,
            owner_name=owner.name if owner else "—",
            status=store.status,
            agent_total=total,
            agent_active=active,
        )
        for store, owner, total, active in rows
    ]


def owner_options(db: Session, current: CurrentUser) -> list[MerchantOwnerOption]:
    """归属销售下拉：仅 sales 角色；销售本人只看自己。"""
    sales_ids = (
        select(UserRole.user_id).join(Role, Role.id == UserRole.role_id).where(Role.code == "sales")
    )
    stmt = (
        select(User, func.count(MerchantStore.id))
        .outerjoin(MerchantStore, MerchantStore.owner_id == User.id)
        .where(User.id.in_(sales_ids))
        .group_by(User.id)
        .order_by(User.name, User.id)
    )
    owner_scope = scoped_owner_id(current)
    if owner_scope is not None:
        stmt = stmt.where(User.id == owner_scope)
    return [
        MerchantOwnerOption(id=user.id, name=user.name, status=user.status, store_count=count or 0)
        for user, count in db.execute(stmt).all()
    ]


def _agent_conditions(current: CurrentUser, filters: MerchantAgentFilter) -> list[object]:
    conditions: list[object] = list(_scope_condition(current))
    if filters.keyword:
        pattern = _like(filters.keyword)
        conditions.append(
            or_(
                MerchantAgent.name.ilike(pattern, escape="\\"),
                MerchantAgent.phone.ilike(pattern, escape="\\"),
                MerchantStore.name.ilike(pattern, escape="\\"),
                User.name.ilike(pattern, escape="\\"),
            )
        )
    if filters.store_id is not None:
        conditions.append(
            MerchantAgent.store_id == filters.store_id
            if is_valid_db_id(filters.store_id)
            else false()
        )
    if filters.owner_id is not None:
        conditions.append(
            MerchantStore.owner_id == filters.owner_id
            if is_valid_db_id(filters.owner_id)
            else false()
        )
    if filters.status != "all":
        conditions.append(MerchantAgent.status == filters.status)
    return conditions


def _agent_select(
    current: CurrentUser, filters: MerchantAgentFilter
) -> Select[tuple[MerchantAgent, MerchantStore, User | None]]:
    return (
        select(MerchantAgent, MerchantStore, User)
        .join(MerchantStore, MerchantStore.id == MerchantAgent.store_id)
        .outerjoin(User, User.id == MerchantStore.owner_id)
        .where(*_agent_conditions(current, filters))
    )


def _agent_out(
    agent: MerchantAgent,
    store: MerchantStore,
    owner: User | None,
    *,
    reveal_phone: bool,
) -> MerchantAgentResponse:
    phone = agent.phone if reveal_phone else mask_agent_phone(agent.phone)
    return MerchantAgentResponse(
        id=agent.id,
        store_id=agent.store_id,
        store_name=store.name,
        store_status=store.status,
        owner_id=store.owner_id,
        owner_name=owner.name if owner else "—",
        name=agent.name,
        phone=phone,
        phone_masked=agent.phone is not None and not reveal_phone,
        status=agent.status,
        remark=agent.remark,
        created_at=agent.created_at,
        updated_at=agent.updated_at,
    )


def list_agents(
    db: Session, current: CurrentUser, filters: MerchantAgentFilter
) -> PaginatedMerchantAgents:
    stmt = _agent_select(current, filters)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    offset = (filters.page - 1) * filters.page_size
    rows = (
        db.execute(
            stmt.order_by(MerchantAgent.updated_at.desc(), MerchantAgent.id.desc())
            .limit(filters.page_size)
            .offset(offset)
        ).all()
        if offset <= DB_BIGINT_MAX
        else []
    )
    return PaginatedMerchantAgents(
        items=[_agent_out(*row, reveal_phone=False) for row in rows],
        total=total,
        page=filters.page,
        page_size=filters.page_size,
    )


def iter_agents(
    db: Session, current: CurrentUser, filters: MerchantAgentFilter
) -> list[MerchantAgentResponse]:
    stmt = _agent_select(current, filters)
    rows = db.execute(stmt.order_by(MerchantAgent.updated_at.desc(), MerchantAgent.id.desc())).all()
    return [_agent_out(*row, reveal_phone=False) for row in rows]


def agent_stats(db: Session, current: CurrentUser) -> MerchantAgentStats:
    scope = _scope_condition(current)
    counts = db.execute(
        select(
            func.count(MerchantAgent.id),
            func.count().filter(MerchantAgent.status == "active"),
            func.count().filter(MerchantAgent.status == "disabled"),
            func.count(func.distinct(MerchantAgent.store_id)).filter(
                MerchantAgent.status == "active"
            ),
        )
        .select_from(MerchantAgent)
        .join(MerchantStore, MerchantStore.id == MerchantAgent.store_id)
        .where(*scope)
    ).one()
    store_total = db.scalar(select(func.count(MerchantStore.id)).where(*scope)) or 0
    return MerchantAgentStats(
        agent_total=counts[0] or 0,
        agent_active=counts[1] or 0,
        agent_disabled=counts[2] or 0,
        covered_store_count=counts[3] or 0,
        store_total=store_total,
        missing_agent_store_count=len(_missing_stores(db, current)),
    )


def get_agent(
    db: Session, current: CurrentUser, agent_id: int, *, reveal_phone: bool = False
) -> MerchantAgentResponse:
    agent, store = agent_or_404(db, current, agent_id)
    owner = db.get(User, store.owner_id)
    return _agent_out(agent, store, owner, reveal_phone=reveal_phone)
