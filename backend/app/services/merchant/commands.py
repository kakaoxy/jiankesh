"""商户门店 / 经纪人写操作与审计（spec 003 §6.4–§6.12、§8）。"""

from fastapi import Request
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.db_ids import ensure_db_id_field
from app.core.errors import AppError
from app.models.merchant_agent import MerchantAgent
from app.models.merchant_store import MerchantStore
from app.schemas.merchant import (
    DeleteStoreResponse,
    MerchantAgentCreate,
    MerchantAgentResponse,
    MerchantAgentUpdate,
    MerchantStoreCreate,
    MerchantStoreResponse,
    MerchantStoreUpdate,
)
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.merchant import queries
from app.services.merchant.common import (
    MSG_NAME_REQUIRED,
    actor,
    agent_or_404,
    agent_snapshot,
    ensure_owner_writable,
    ensure_phone,
    ensure_sales_owner,
    scoped_owner_id,
    store_or_404,
    store_snapshot,
)

_DUPLICATE_MESSAGE = "保存失败，请检查输入后重试"


def _commit_or_422(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            _DUPLICATE_MESSAGE,
            code=42201,
            status_code=422,
            field_errors={"name": _DUPLICATE_MESSAGE},
        ) from exc


def create_store(
    db: Session, request: Request, current: CurrentUser, payload: MerchantStoreCreate
) -> MerchantStoreResponse:
    ensure_owner_writable(current, payload.owner_id)
    ensure_sales_owner(db, payload.owner_id)
    store = MerchantStore(
        owner_id=payload.owner_id,
        name=payload.name,
        company=payload.company,
        district=payload.district,
        area=payload.area,
        address=payload.address,
        invoice_title=payload.invoice_title,
        status=payload.status,
        remark=payload.remark,
        created_by=current.id,
        updated_by=current.id,
    )
    db.add(store)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            _DUPLICATE_MESSAGE,
            code=42201,
            status_code=422,
            field_errors={"name": _DUPLICATE_MESSAGE},
        ) from exc

    record_audit(
        db,
        request,
        action_code="merchant.store.create",
        result="success",
        actor=actor(db, current),
        object_type="merchant_store",
        object_id=str(store.id),
        object_name=store.name,
        detail_summary=f"新增门店「{store.name}」",
        after=store_snapshot(store),
    )
    _commit_or_422(db)
    return queries.get_store(db, current, store.id)


def update_store(
    db: Session,
    request: Request,
    current: CurrentUser,
    store_id: int,
    payload: MerchantStoreUpdate,
) -> MerchantStoreResponse:
    store = store_or_404(db, current, store_id, for_update=True)
    updates = payload.model_dump(exclude_unset=True)
    if "name" in updates and not updates["name"]:
        raise AppError(
            MSG_NAME_REQUIRED, code=42201, status_code=422, field_errors={"name": MSG_NAME_REQUIRED}
        )
    if "owner_id" in updates:
        owner_id = updates["owner_id"]
        if owner_id is None:
            raise AppError(
                "请选择所属销售",
                code=42201,
                status_code=422,
                field_errors={"owner_id": "请选择所属销售"},
            )
        ensure_owner_writable(current, owner_id)
        ensure_sales_owner(db, owner_id, require_active=owner_id != store.owner_id)

    before = store_snapshot(store)
    for field, value in updates.items():
        setattr(store, field, value)
    store.updated_by = current.id

    summary = f"编辑门店「{store.name}」"
    if set(updates) == {"status"}:
        summary = f"{'启用' if store.status == 'active' else '停用'}门店「{store.name}」"

    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            _DUPLICATE_MESSAGE,
            code=42201,
            status_code=422,
            field_errors={"name": _DUPLICATE_MESSAGE},
        ) from exc

    record_audit(
        db,
        request,
        action_code="merchant.store.update",
        result="success",
        actor=actor(db, current),
        object_type="merchant_store",
        object_id=str(store.id),
        object_name=store.name,
        detail_summary=summary,
        before=before,
        after=store_snapshot(store),
    )
    _commit_or_422(db)
    return queries.get_store(db, current, store.id)


def delete_store(
    db: Session, request: Request, current: CurrentUser, store_id: int
) -> DeleteStoreResponse:
    """设计稿明确的级联：同事务先删该门店经纪人，再删门店，写一条审计。"""
    store = store_or_404(db, current, store_id, for_update=True)

    agent_count = (
        db.scalar(select(func.count(MerchantAgent.id)).where(MerchantAgent.store_id == store_id))
        or 0
    )
    db.execute(delete(MerchantAgent).where(MerchantAgent.store_id == store_id))
    record_audit(
        db,
        request,
        action_code="merchant.store.delete",
        result="success",
        actor=actor(db, current),
        object_type="merchant_store",
        object_id=str(store.id),
        object_name=store.name,
        detail_summary=f"删除门店「{store.name}」及 {agent_count} 名经纪人",
        before={**store_snapshot(store), "agent_count": agent_count},
        after={"deleted": True, "deleted_agents": agent_count},
    )
    db.delete(store)
    _commit_or_422(db)
    return DeleteStoreResponse(deleted_agents=agent_count)


def create_agent(
    db: Session, request: Request, current: CurrentUser, payload: MerchantAgentCreate
) -> MerchantAgentResponse:
    # 请求体引用 ID 越界：422 + fieldErrors.store_id，不绑定 int4 参数。
    ensure_db_id_field(payload.store_id, "store_id")
    # 锁门店行：与删店事务串行，避免门店删除后仍插入孤儿经纪人。
    store = db.execute(
        select(MerchantStore).where(MerchantStore.id == payload.store_id).with_for_update()
    ).scalar_one_or_none()
    scoped = scoped_owner_id(current)
    if store is None or (scoped is not None and store.owner_id != scoped):
        raise AppError(
            "所属门店不存在",
            code=42223,
            status_code=422,
            field_errors={"store_id": "所属门店不存在"},
        )
    if store.status != "active":
        raise AppError(
            "门店已停用，不能新增经纪人",
            code=42223,
            status_code=422,
            field_errors={"store_id": "门店已停用，不能新增经纪人"},
        )
    agent = MerchantAgent(
        store_id=store.id,
        name=payload.name,
        phone=ensure_phone(payload.phone),
        status=payload.status,
        remark=payload.remark,
        created_by=current.id,
        updated_by=current.id,
    )
    db.add(agent)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            _DUPLICATE_MESSAGE,
            code=42201,
            status_code=422,
            field_errors={"name": _DUPLICATE_MESSAGE},
        ) from exc

    record_audit(
        db,
        request,
        action_code="merchant.agent.create",
        result="success",
        actor=actor(db, current),
        object_type="merchant_agent",
        object_id=str(agent.id),
        object_name=agent.name,
        detail_summary=f"新增经纪人「{agent.name}」（门店「{store.name}」）",
        after={**agent_snapshot(agent), "store_name": store.name},
    )
    _commit_or_422(db)
    return queries.get_agent(db, current, agent.id, reveal_phone=True)


def update_agent(
    db: Session,
    request: Request,
    current: CurrentUser,
    agent_id: int,
    payload: MerchantAgentUpdate,
) -> MerchantAgentResponse:
    agent, store = agent_or_404(db, current, agent_id, for_update=True)
    previous_store_name = store.name
    updates = payload.model_dump(exclude_unset=True)
    if "name" in updates and not updates["name"]:
        raise AppError(
            MSG_NAME_REQUIRED, code=42201, status_code=422, field_errors={"name": MSG_NAME_REQUIRED}
        )
    if "store_id" in updates:
        store_id = updates["store_id"]
        if store_id is None:
            raise AppError(
                "请选择所属门店",
                code=42201,
                status_code=422,
                field_errors={"store_id": "请选择所属门店"},
            )
        if store_id != agent.store_id:
            ensure_db_id_field(store_id, "store_id")
            store = store_or_404(db, current, store_id, for_update=True)
            if store.status != "active":
                raise AppError(
                    "门店已停用，不能转入经纪人",
                    code=42223,
                    status_code=422,
                    field_errors={"store_id": "门店已停用，不能转入经纪人"},
                )
    if "phone" in updates:
        updates["phone"] = ensure_phone(updates["phone"])

    before = {**agent_snapshot(agent), "store_name": previous_store_name}
    for field, value in updates.items():
        setattr(agent, field, value)
    agent.updated_by = current.id

    summary = f"编辑经纪人「{agent.name}」（门店「{store.name}」）"
    if set(updates) == {"status"}:
        summary = f"{'启用' if agent.status == 'active' else '停用'}经纪人「{agent.name}」"

    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            _DUPLICATE_MESSAGE,
            code=42201,
            status_code=422,
            field_errors={"name": _DUPLICATE_MESSAGE},
        ) from exc

    record_audit(
        db,
        request,
        action_code="merchant.agent.update",
        result="success",
        actor=actor(db, current),
        object_type="merchant_agent",
        object_id=str(agent.id),
        object_name=agent.name,
        detail_summary=summary,
        before=before,
        after={**agent_snapshot(agent), "store_name": store.name},
    )
    _commit_or_422(db)
    return queries.get_agent(db, current, agent.id, reveal_phone=True)


def delete_agent(db: Session, request: Request, current: CurrentUser, agent_id: int) -> None:
    agent, store = agent_or_404(db, current, agent_id, for_update=True)
    record_audit(
        db,
        request,
        action_code="merchant.agent.delete",
        result="success",
        actor=actor(db, current),
        object_type="merchant_agent",
        object_id=str(agent.id),
        object_name=agent.name,
        detail_summary=f"删除经纪人「{agent.name}」（门店「{store.name}」）",
        before={**agent_snapshot(agent), "store_name": store.name},
        after={"deleted": True},
    )
    db.delete(agent)
    _commit_or_422(db)
