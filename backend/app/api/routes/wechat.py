"""服务号微信通知路由（042）：绑定状态、一次性票据、网页授权回调、下发记录。

网页授权是浏览器整页跳转（非 XHR），回调里出错也必须在页面给出可读结果，
因此 authorize/callback 一律 302 回前端绑定页并按 `result` 展示，不抛 JSON 错误。
"""

import logging
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_password_settled, require_permission
from app.core.config import settings
from app.core.db import get_db
from app.core.errors import AppError
from app.models import User
from app.schemas.wechat import (
    WechatBindingStatus,
    WechatBindTicketResponse,
    WechatNotificationItem,
    WechatNotificationListResponse,
    WechatSubscribeRefreshResponse,
)
from app.services.audit.writer import write_audit
from app.services.wechat import (
    TicketError,
    bind_openid,
    build_authorize_url,
    exchange_code_for_openid,
    get_binding,
    issue_state,
    issue_ticket,
    list_notifications,
    mask_openid,
    refresh_subscribe_status,
    verify_state,
    verify_ticket,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/wechat/oa", tags=["wechat"])

DbDep = Annotated[Session, Depends(get_db)]

NOTIFICATION_VIEW = [Depends(require_permission("order.dispatch.view"))]

BIND_PATH = "/wx/bind"


def _bind_redirect(result: str, *, reason: str | None = None) -> RedirectResponse:
    """回到前端绑定页并带上结果；reason 只放短文案，避免泄漏内部细节。"""
    target = f"{settings.app_origin.rstrip('/')}{BIND_PATH}?result={quote(result)}"
    if reason:
        target = f"{target}&reason={quote(reason)}"
    return RedirectResponse(target, status_code=302)


def _template_ready() -> bool:
    return bool(settings.wechat_oa_template_id.strip())


@router.get("/status", response_model=WechatBindingStatus, summary="服务号绑定状态")
def wechat_status(db: DbDep, current: CurrentUserDep) -> WechatBindingStatus:
    binding = get_binding(db, current.id)
    return WechatBindingStatus(
        bound=binding is not None,
        openid_masked=mask_openid(binding.openid) if binding is not None else None,
        subscribe_status=binding.subscribe_status if binding is not None else "unknown",
        enabled=settings.wechat_oa_enabled,
        template_ready=_template_ready(),
    )


@router.post(
    "/bind-ticket",
    response_model=WechatBindTicketResponse,
    dependencies=[Depends(require_password_settled())],
    summary="生成一次性微信绑定链接",
)
def create_bind_ticket(current: CurrentUserDep) -> WechatBindTicketResponse:
    if not settings.wechat_oa_enabled:
        raise AppError("微信提醒暂未开放", code=40910, status_code=409)
    url = f"{settings.app_origin.rstrip('/')}{BIND_PATH}?ticket={quote(issue_ticket(current.id))}"
    return WechatBindTicketResponse(url=url)


@router.get("/authorize", summary="跳转服务号网页授权（浏览器整页）")
def authorize(ticket: str = Query("", max_length=512)) -> RedirectResponse:
    try:
        user_id = verify_ticket(ticket)
    except TicketError as exc:
        return _bind_redirect("expired", reason=str(exc))
    if not settings.wechat_oa_enabled:
        return _bind_redirect("disabled", reason="微信提醒暂未开放")
    redirect_uri = f"{settings.app_origin.rstrip('/')}/api/v1/wechat/oa/callback"
    return RedirectResponse(
        build_authorize_url(redirect_uri, issue_state(user_id)), status_code=302
    )


@router.get("/callback", summary="服务号网页授权回调")
def callback(
    request: Request,
    db: DbDep,
    code: str = Query("", max_length=512),
    state: str = Query("", max_length=512),
) -> RedirectResponse:
    try:
        user_id = verify_state(state)
    except TicketError as exc:
        return _bind_redirect("expired", reason=str(exc))
    if not code:
        return _bind_redirect("error", reason="缺少授权码，请重新发起绑定")
    try:
        openid, unionid = exchange_code_for_openid(code)
        binding = bind_openid(db, user_id=user_id, openid=openid, unionid=unionid)
    except AppError as exc:
        db.rollback()
        return _bind_redirect("conflict", reason=exc.message)
    except Exception as exc:  # 微信接口异常/网络问题：页面提示重试，不吞成白屏
        db.rollback()
        logger.warning("服务号绑定失败 user_id=%s：%s", user_id, exc, exc_info=True)
        return _bind_redirect("error", reason="微信授权失败，请稍后重试")
    actor = db.get(User, user_id)
    write_audit(
        db,
        actor=actor,
        module=None,
        action_code="wechat.oa.bind",
        result="success",
        request=request,
        object_type="user",
        object_id=str(user_id),
        detail_summary=f"绑定服务号微信 {mask_openid(binding.openid)}",
        after_json={"openid_masked": mask_openid(binding.openid)},
    )
    db.commit()
    return _bind_redirect("ok")


@router.post(
    "/refresh-status",
    response_model=WechatSubscribeRefreshResponse,
    dependencies=[Depends(require_password_settled())],
    summary="刷新服务号关注状态",
)
def refresh_status(db: DbDep, current: CurrentUserDep) -> WechatSubscribeRefreshResponse:
    binding = get_binding(db, current.id)
    if binding is None:
        raise AppError("尚未绑定服务号微信", code=40410, status_code=404)
    subscribed = refresh_subscribe_status(db, binding)
    db.commit()
    return WechatSubscribeRefreshResponse(
        subscribe_status="subscribed" if subscribed else binding.subscribe_status
    )


@router.get(
    "/notifications",
    response_model=WechatNotificationListResponse,
    dependencies=NOTIFICATION_VIEW,
    summary="报单提醒下发记录（验收与排查）",
)
def notification_list(
    db: DbDep,
    order_id: int | None = Query(None, ge=1),
    status: str | None = Query(None, pattern="^(pending|sent|failed|skipped)$"),
    limit: int = Query(200, ge=1, le=500),
) -> WechatNotificationListResponse:
    items = list_notifications(db, order_id=order_id, status=status, limit=limit)
    return WechatNotificationListResponse(items=[WechatNotificationItem(**item) for item in items])
