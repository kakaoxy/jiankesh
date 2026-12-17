"""服务号微信通知路由（042）：绑定状态、一次性票据、网页授权回调、下发记录。

网页授权是浏览器整页跳转（非 XHR），回调里出错也必须在页面给出可读结果，
因此 authorize/callback 一律 302 回前端绑定页并按 `result` 展示，不抛 JSON 错误。
"""

import asyncio
import logging
import secrets
import time
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import PlainTextResponse, RedirectResponse
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_password_settled, require_permission
from app.core.config import settings
from app.core.db import get_db
from app.core.errors import AppError
from app.schemas.wechat import (
    WechatBindingStatus,
    WechatBindQrcodeResponse,
    WechatBindTicketResponse,
    WechatNotificationItem,
    WechatNotificationListResponse,
    WechatSubscribeRefreshResponse,
)
from app.services.wechat import (
    TICKET_TTL_SECONDS,
    PushError,
    TicketError,
    WechatApiError,
    WechatTransportError,
    bind_by_auth_code,
    build_authorize_url,
    build_encrypted_reply,
    build_text_reply,
    create_temp_qrcode,
    get_binding,
    handle_event,
    issue_state,
    issue_ticket,
    list_notifications,
    mask_openid,
    parse_incoming,
    refresh_subscribe_status_for_user,
    showqrcode_url,
    verify_signature,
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


@router.post(
    "/qrcode",
    response_model=WechatBindQrcodeResponse,
    dependencies=[Depends(require_password_settled())],
    summary="生成扫码绑定服务号的二维码（主路径）",
)
def create_bind_qrcode(current: CurrentUserDep) -> WechatBindQrcodeResponse:
    """临时带参二维码，scene = 绑定票据；用户扫码关注/扫码即完成绑定（走 /event 推送）。"""
    if not settings.wechat_oa_enabled:
        raise AppError("微信提醒暂未开放", code=40910, status_code=409)
    scene = issue_ticket(current.id)
    try:
        qr_ticket = create_temp_qrcode(scene, expire_seconds=TICKET_TTL_SECONDS)
    except (WechatApiError, WechatTransportError) as exc:
        logger.warning("生成服务号绑定二维码失败 user_id=%s：%s", current.id, exc)
        raise AppError("生成绑定二维码失败，请稍后重试", code=50210, status_code=502) from exc
    return WechatBindQrcodeResponse(
        qrcode_url=showqrcode_url(qr_ticket), expires_in=TICKET_TTL_SECONDS
    )


@router.get("/event", include_in_schema=False, summary="服务号消息推送接入校验（微信调用）")
def wechat_event_verify(
    signature: str = Query(""),
    timestamp: str = Query(""),
    nonce: str = Query(""),
    echostr: str = Query("", max_length=2048),
) -> PlainTextResponse:
    if not verify_signature(signature, timestamp, nonce):
        return PlainTextResponse("invalid signature", status_code=403)
    return PlainTextResponse(echostr)


@router.post("/event", include_in_schema=False, summary="服务号消息推送事件（微信调用）")
async def wechat_event(request: Request, db: DbDep) -> Response:
    body = await request.body()
    params = dict(request.query_params)
    try:
        message = await asyncio.to_thread(parse_incoming, body, params)
    except PushError as exc:
        logger.warning("服务号推送验签/解密失败：%s", exc)
        return PlainTextResponse("invalid", status_code=403)
    reply_text = await asyncio.to_thread(handle_event, message, db, request=request)
    if not reply_text:
        return PlainTextResponse("success")
    # 被动回复：SCAN（已关注用户扫码）微信本身无提示，靠这条文本让用户知道绑定成功。
    plain_xml = build_text_reply(message, reply_text)
    if params.get("encrypt_type") == "aes" or params.get("msg_signature"):
        timestamp = str(int(time.time()))
        nonce = params.get("nonce") or secrets.token_hex(8)
        xml = build_encrypted_reply(plain_xml, timestamp=timestamp, nonce=nonce)
    else:
        xml = plain_xml
    return Response(content=xml, media_type="application/xml")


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
        bind_by_auth_code(db, user_id=user_id, code=code, request=request)
    except AppError as exc:
        return _bind_redirect("conflict", reason=exc.message)
    except Exception as exc:  # 微信接口异常/网络问题：页面提示重试，不吞成白屏
        logger.warning("服务号绑定失败 user_id=%s：%s", user_id, exc, exc_info=True)
        return _bind_redirect("error", reason="微信授权失败，请稍后重试")
    return _bind_redirect("ok")


@router.post(
    "/refresh-status",
    response_model=WechatSubscribeRefreshResponse,
    dependencies=[Depends(require_password_settled())],
    summary="刷新服务号关注状态",
)
def refresh_status(db: DbDep, current: CurrentUserDep) -> WechatSubscribeRefreshResponse:
    return WechatSubscribeRefreshResponse(
        subscribe_status=refresh_subscribe_status_for_user(db, current.id)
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
