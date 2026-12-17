"""员工 ↔ 服务号 openid 的绑定与关注状态（042）。

一个员工只绑一个微信（UNIQUE user_id），一个 openid 只能绑一个员工（UNIQUE openid）：
换绑覆盖本人行；openid 已属他人时按冲突处理，避免一条微信被两个账号抢占。
"""

import logging
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import User, UserWechatBinding
from app.services.audit.writer import write_audit
from app.services.wechat.client import exchange_code_for_openid, is_subscribed

logger = logging.getLogger(__name__)

STATUS_UNKNOWN = "unknown"
STATUS_SUBSCRIBED = "subscribed"
STATUS_UNSUBSCRIBED = "unsubscribed"


def get_binding(db: Session, user_id: int) -> UserWechatBinding | None:
    return db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == user_id))


def mask_openid(openid: str | None) -> str | None:
    """审计与页面展示只给首尾片段，不落完整 openid。"""
    if not openid:
        return None
    if len(openid) <= 8:
        return f"{openid[:2]}***"
    return f"{openid[:6]}***{openid[-4:]}"


def record_bind_audit(
    db: Session,
    *,
    user_id: int,
    binding: UserWechatBinding,
    request: Request | None = None,
) -> None:
    """绑定/换绑服务号微信的审计（扫码主路径与网页授权兜底共用，只 add 不 commit）。"""
    masked = mask_openid(binding.openid)
    write_audit(
        db,
        actor=db.get(User, user_id),
        module=None,
        action_code="wechat.oa.bind",
        result="success",
        request=request,
        object_type="user",
        object_id=str(user_id),
        detail_summary=f"绑定服务号微信 {masked}",
        after_json={"openid_masked": masked},
    )


def bind_openid(
    db: Session, *, user_id: int, openid: str, unionid: str | None
) -> UserWechatBinding:
    """写入或覆盖绑定（调用方负责提交与审计）。"""
    owner = db.scalar(select(UserWechatBinding).where(UserWechatBinding.openid == openid))
    if owner is not None and owner.user_id != user_id:
        raise AppError(
            "该微信已绑定其他员工账号，请联系管理员解绑后再试",
            code=40901,
            status_code=409,
        )
    binding = get_binding(db, user_id)
    if binding is None:
        binding = UserWechatBinding(
            user_id=user_id,
            openid=openid,
            unionid=unionid,
            subscribe_status=STATUS_UNKNOWN,
        )
        db.add(binding)
    else:
        binding.openid = openid
        if unionid:
            binding.unionid = unionid
        binding.subscribe_status = STATUS_UNKNOWN
        binding.subscribe_checked_at = None
    db.flush()
    return binding


def set_subscribed(db: Session, binding: UserWechatBinding, *, subscribed: bool) -> None:
    """记录关注状态（调用方负责提交）。"""
    binding.subscribe_status = STATUS_SUBSCRIBED if subscribed else STATUS_UNSUBSCRIBED
    binding.subscribe_checked_at = datetime.now(UTC)


def refresh_subscribe_status(db: Session, binding: UserWechatBinding) -> bool:
    """调 `user/info` 复核关注状态；微信接口异常时保持原状态，不误判为未关注。"""
    try:
        subscribed = is_subscribed(binding.openid)
    except Exception as exc:  # 网络/接口问题不影响绑定本身，只留痕
        logger.warning("查询服务号关注状态失败 user_id=%s：%s", binding.user_id, exc)
        return binding.subscribe_status == STATUS_SUBSCRIBED
    set_subscribed(db, binding, subscribed=subscribed)
    return subscribed


def bind_by_auth_code(
    db: Session, *, user_id: int, code: str, request: Request
) -> UserWechatBinding:
    """网页授权 code → openid → 覆盖绑定 → 审计 → 提交（一次事务，Router 只做跳转）。"""
    try:
        openid, unionid = exchange_code_for_openid(code)
        binding = bind_openid(db, user_id=user_id, openid=openid, unionid=unionid)
    except Exception:
        db.rollback()
        raise
    record_bind_audit(db, user_id=user_id, binding=binding, request=request)
    db.commit()
    return binding


def refresh_subscribe_status_for_user(db: Session, user_id: int) -> str:
    """复核关注状态并提交；未绑定抛 404。返回值与提交前的绑定状态一致。"""
    binding = get_binding(db, user_id)
    if binding is None:
        raise AppError("尚未绑定服务号微信", code=40410, status_code=404)
    refresh_subscribe_status(db, binding)
    status = binding.subscribe_status
    db.commit()
    return status
