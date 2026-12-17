"""商户门店模块共享常量、数据范围判断与实体定位（spec 003 §5/§7）。"""

import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db_ids import ensure_db_id_field, is_valid_db_id
from app.core.errors import AppError
from app.core.security import mask_phone
from app.models.merchant_agent import MerchantAgent
from app.models.merchant_store import MerchantStore
from app.models.role import Role, UserRole
from app.models.user import User
from app.services.auth import CurrentUser

MSG_STORE_NOT_FOUND = "门店不存在"
MSG_AGENT_NOT_FOUND = "经纪人不存在"
MSG_OWNER_INVALID = "所属销售不存在或不是销售角色"
MSG_OWNER_FORBIDDEN = "只能维护本人的门店"
MSG_PHONE_INVALID = "请输入 11 位手机号"
MSG_NAME_REQUIRED = "请输入名称"

STORE_STATUS_LABELS = {"active": "启用", "disabled": "停用"}
PHONE_RE = re.compile(r"^1[3-9]\d{9}$")

_ALL_SCOPE_CODES = frozenset({"all", "all_orders", "finance"})


def has_all_scope(current: CurrentUser) -> bool:
    """全量可见：all（管理员）/ all_orders（跟单）/ finance（财务）。"""
    return bool(_ALL_SCOPE_CODES & set(current.effective_scopes))


def scoped_owner_id(current: CurrentUser) -> int | None:
    """销售（self_store）及更窄范围只能看本人门店，返回本人 id；全量返回 None。"""
    return None if has_all_scope(current) else current.id


def actor(db: Session, current: CurrentUser) -> User:
    user = db.get(User, current.id)
    if user is None:  # 会话用户被删除，按未认证处理
        raise AppError("登录状态已失效，请重新登录", code=40101, status_code=401)
    return user


def _visible(current: CurrentUser, owner_id: int) -> bool:
    owner_scope = scoped_owner_id(current)
    return owner_scope is None or owner_scope == owner_id


def store_or_404(
    db: Session, current: CurrentUser, store_id: int, *, for_update: bool = False
) -> MerchantStore:
    """越权与不存在统一 404，避免泄露他人门店是否存在。"""
    if not is_valid_db_id(store_id):
        raise AppError(MSG_STORE_NOT_FOUND, code=40421, status_code=404)
    stmt = select(MerchantStore).where(MerchantStore.id == store_id)
    if for_update:
        stmt = stmt.with_for_update()
    store = db.scalar(stmt)
    if store is None or not _visible(current, store.owner_id):
        raise AppError(MSG_STORE_NOT_FOUND, code=40421, status_code=404)
    return store


def agent_or_404(
    db: Session, current: CurrentUser, agent_id: int, *, for_update: bool = False
) -> tuple[MerchantAgent, MerchantStore]:
    if not is_valid_db_id(agent_id):
        raise AppError(MSG_AGENT_NOT_FOUND, code=40422, status_code=404)
    agent = db.get(MerchantAgent, agent_id)
    if agent is None:
        raise AppError(MSG_AGENT_NOT_FOUND, code=40422, status_code=404)
    store = store_or_404(db, current, agent.store_id, for_update=for_update)
    if for_update:
        # 锁序统一为“先门店后经纪人”，与删店级联一致，避免交叉等待。
        agent = db.execute(
            select(MerchantAgent)
            .where(MerchantAgent.id == agent_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one_or_none()
        if agent is None:  # 等锁期间已被删除
            raise AppError(MSG_AGENT_NOT_FOUND, code=40422, status_code=404)
    return agent, store


def ensure_sales_owner(db: Session, owner_id: int, *, require_active: bool = True) -> User:
    # 请求体引用 ID 越界：422 + fieldErrors.owner_id，不绑定 int4 参数。
    ensure_db_id_field(owner_id, "owner_id")
    owner = db.get(User, owner_id)
    if owner is None:
        raise AppError(
            MSG_OWNER_INVALID,
            code=42222,
            status_code=422,
            field_errors={"owner_id": MSG_OWNER_INVALID},
        )
    if require_active and owner.status != "active":
        raise AppError(
            "所属销售已停用",
            code=42222,
            status_code=422,
            field_errors={"owner_id": "所属销售已停用"},
        )
    sales = db.execute(
        select(Role.code)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(UserRole.user_id == owner_id)
    ).scalars()
    if "sales" not in set(sales):
        raise AppError(
            MSG_OWNER_INVALID,
            code=42222,
            status_code=422,
            field_errors={"owner_id": MSG_OWNER_INVALID},
        )
    return owner


def ensure_owner_writable(current: CurrentUser, owner_id: int) -> None:
    owner_scope = scoped_owner_id(current)
    if owner_scope is not None and owner_scope != owner_id:
        raise AppError(MSG_OWNER_FORBIDDEN, code=40304, status_code=403)


def ensure_phone(raw: str | None) -> str | None:
    """手机号选填；服务层兜底校验并返回 null 或 11 位手机号。"""
    if raw is None:
        return None
    phone = raw.strip()
    if not phone:
        return None
    if not PHONE_RE.fullmatch(phone):
        raise AppError(
            MSG_PHONE_INVALID,
            code=42221,
            status_code=422,
            field_errors={"phone": MSG_PHONE_INVALID},
        )
    return phone


def mask_agent_phone(phone: str | None) -> str | None:
    return mask_phone(phone) if phone else None


def store_snapshot(store: MerchantStore) -> dict[str, Any]:
    return {
        "name": store.name,
        "company": store.company,
        "district": store.district,
        "area": store.area,
        "address": store.address,
        "invoice_title": store.invoice_title,
        "status": store.status,
        "status_label": STORE_STATUS_LABELS.get(store.status, store.status),
        "owner_id": store.owner_id,
        "remark": store.remark,
    }


def agent_snapshot(agent: MerchantAgent) -> dict[str, Any]:
    return {
        "store_id": agent.store_id,
        "name": agent.name,
        "phone": mask_agent_phone(agent.phone),
        "status": agent.status,
        "status_label": STORE_STATUS_LABELS.get(agent.status, agent.status),
        "remark": agent.remark,
    }
