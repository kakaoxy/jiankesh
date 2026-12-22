"""小程序微信快捷登录：绑定、解绑与用微信身份续签会话。"""

import logging
from typing import NoReturn

from fastapi import Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.security import wechat_bind_limiter, wechat_login_limiter
from app.models import MiniappWechatBinding, User
from app.schemas.auth import MiniappWechatBindingStatus
from app.services.audit import record_audit
from app.services.auth_common import CurrentUser, LoginResult, _client_ip
from app.services.auth_login import issue_session
from app.services.miniapp_bindings import (
    delete_binding_for_user,
    get_binding_by_openid,
    get_binding_by_user,
)
from app.services.wechat.binding import mask_openid
from app.services.wechat.client import (
    WechatApiError,
    WechatTransportError,
    exchange_miniapp_code,
)

logger = logging.getLogger(__name__)

MSG_UNAVAILABLE = "微信快捷登录暂不可用，请使用账号密码登录"
MSG_UNBOUND = "当前微信尚未绑定账号，请使用账号密码登录"
MSG_INVALID_CODE = "微信登录验证失败，请重试"
MSG_CONFLICT = "该微信已绑定其他账号，请先登录原账号解除绑定"
# 微信侧配置/上游故障：返回 50302，让客户端保留现场重试，而不是误报 code 无效。
UNAVAILABLE_ERRCODES = frozenset(
    {-1, 40001, 40013, 40014, 40125, 40164, 41002, 41004, 45009, 45011, 61004, 89503}
)


def _available() -> bool:
    return bool(settings.wechat_miniapp_appid.strip() and settings.wechat_miniapp_appsecret.strip())


def _unavailable() -> NoReturn:
    raise AppError(MSG_UNAVAILABLE, code=50302, status_code=503)


def _exchange_openid(code: str) -> str:
    code = code.strip()
    if not code:
        raise AppError(MSG_INVALID_CODE, code=40104, status_code=401)
    if not _available():
        _unavailable()
    try:
        return exchange_miniapp_code(code)
    except WechatTransportError:
        logger.warning("小程序 code 换 openid 失败：微信接口不可用")
        _unavailable()
    except WechatApiError as exc:
        logger.warning(
            "小程序 code 换 openid 失败 errcode=%s errmsg=%s", exc.errcode, exc.errmsg[:200]
        )
        if exc.errcode in UNAVAILABLE_ERRCODES:
            _unavailable()
        raise AppError(MSG_INVALID_CODE, code=40104, status_code=401) from None


def wechat_login(db: Session, request: Request, *, code: str) -> LoginResult:
    """用当前微信的 openid 查绑定并签发普通会话；未绑定/停用不签发。"""
    if not _available():
        _unavailable()
    limiter_key = f"wechat_login:{_client_ip(request)}"
    window_seconds = settings.auth_wechat_login_rate_window_minutes * 60
    slot = wechat_login_limiter.acquire(
        limiter_key, settings.auth_wechat_login_rate_limit, window_seconds
    )
    if slot is None:
        raise AppError("操作过于频繁，请稍后重试", code=42901, status_code=429)
    openid = _exchange_openid(code)
    binding = get_binding_by_openid(db, openid)
    if binding is None:
        raise AppError(MSG_UNBOUND, code=40103, status_code=401)
    user = db.get(User, binding.user_id)
    if user is None or user.status != "active":
        raise AppError(MSG_UNBOUND, code=40103, status_code=401)
    if user.must_change_password:
        raise AppError("请先修改初始密码", code=40303, status_code=403)
    result = issue_session(
        db,
        request,
        user,
        remember=False,
        audit_action="auth.wechat_login",
        detail_summary="微信快捷登录",
    )
    # 只有失败/异常尝试消耗共享出口 IP 的额度，避免办公网 NAT 下正常续期互相挤占。
    wechat_login_limiter.release(limiter_key, slot, window_seconds)
    return result


def binding_status(db: Session, user_id: int) -> MiniappWechatBindingStatus:
    binding = get_binding_by_user(db, user_id)
    return MiniappWechatBindingStatus(
        bound=binding is not None,
        bound_at=binding.created_at if binding is not None else None,
        available=_available(),
    )


def bind_wechat(
    db: Session, request: Request, current: CurrentUser, *, code: str
) -> MiniappWechatBindingStatus:
    if not _available():
        _unavailable()
    if not wechat_bind_limiter.allow(
        f"wechat_bind:{current.id}",
        settings.auth_wechat_login_rate_limit,
        settings.auth_wechat_login_rate_window_minutes * 60,
    ):
        raise AppError("操作过于频繁，请稍后重试", code=42901, status_code=429)
    openid = _exchange_openid(code)
    owner = get_binding_by_openid(db, openid)
    if owner is not None and owner.user_id != current.id:
        raise AppError(MSG_CONFLICT, code=40903, status_code=409)

    binding = get_binding_by_user(db, current.id)
    if binding is None:
        binding = MiniappWechatBinding(user_id=current.id, openid=openid)
        db.add(binding)
    else:
        binding.openid = openid
    try:
        db.flush()
        record_audit(
            db,
            request,
            action_code="auth.wechat_bind",
            result="success",
            actor=db.get(User, current.id),
            object_type="user",
            object_id=str(current.id),
            object_name=current.name,
            detail_summary="绑定小程序微信快捷登录",
            after={"openid_masked": mask_openid(openid)},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(MSG_CONFLICT, code=40903, status_code=409) from None
    return binding_status(db, current.id)


def unbind_wechat(
    db: Session, request: Request, current: CurrentUser
) -> MiniappWechatBindingStatus:
    openid = delete_binding_for_user(db, current.id)
    if openid is not None:
        record_audit(
            db,
            request,
            action_code="auth.wechat_unbind",
            result="success",
            actor=db.get(User, current.id),
            object_type="user",
            object_id=str(current.id),
            object_name=current.name,
            detail_summary="解除小程序微信快捷登录",
            after={"openid_masked": mask_openid(openid)},
        )
    db.commit()
    return binding_status(db, current.id)
