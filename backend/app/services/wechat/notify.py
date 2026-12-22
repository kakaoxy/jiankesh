"""报单通知的入队与后台下发（042）。

`enqueue_order_created` 在报单事务里调用（只 add/flush、不 commit）：随报单一起提交，
报单回滚则不留幽灵通知；微信侧发送由 `drain_pending` 的后台循环完成，
任何发送异常都不回到请求路径（报单接口不受微信可用性影响）。
"""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import metrics
from app.core.business_permissions import FOLLOW_UP_PERMISSION_KEYS
from app.core.config import settings
from app.core.db import SessionLocal
from app.models import (
    Role,
    RolePermission,
    User,
    UserRole,
    UserWechatBinding,
    WechatNotification,
)
from app.services.wechat.binding import set_subscribed
from app.services.wechat.client import WechatApiError, WechatTransportError, send_template_message
from app.services.wechat.payload import build_order_created_data, order_created_pagepath

logger = logging.getLogger(__name__)

KIND_ORDER_CREATED = "order.created"

STATUS_PENDING = "pending"
STATUS_SENT = "sent"
STATUS_FAILED = "failed"
STATUS_SKIPPED = "skipped"

# 暂时性失败（系统繁忙/频率/凭据/IP 未就绪）→ 退避重试。
RETRY_ERRCODES = frozenset({-1, 40001, 40014, 45009, 45011, 61004, 89503})
# 未关注或 openid 无效 → 终态并在绑定行上反推未关注。
UNSUBSCRIBE_ERRCODES = frozenset({40003, 43004})
# 模板消息跳转路径无效（正式版小程序没有该页面）：降级为无跳转发送，不让整条提醒丢失。
INVALID_PAGEPATH_ERRCODE = 40165
RETRY_DELAYS_SECONDS = (10, 60, 300)
# 首次失败后按上面三档各重试一次，第 4 次仍失败转终态；使最后一档 300s 真正生效。
MAX_ATTEMPTS = len(RETRY_DELAYS_SECONDS) + 1


def follow_up_recipients(db: Session) -> list[tuple[int, str]]:
    """具备跟单权限的在职员工（与「跟单人/接待人候选」同一口径，C3）。"""
    rows = db.execute(
        select(User.id, User.name)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .where(
            User.status == "active",
            RolePermission.permission_key.in_(FOLLOW_UP_PERMISSION_KEYS),
        )
        .distinct()
        .order_by(User.name, User.id)
    ).all()
    return [(user_id, name) for user_id, name in rows]


def enqueue_order_created(db: Session, order: Any) -> int:
    """为每个跟单权限员工写一条待发记录；未绑定者留 skipped 痕迹便于排查覆盖率。"""
    if not settings.wechat_oa_enabled:
        return 0
    recipients = follow_up_recipients(db)
    if not recipients:
        return 0
    bindings = {
        binding.user_id: binding
        for binding in db.scalars(
            select(UserWechatBinding).where(
                UserWechatBinding.user_id.in_([user_id for user_id, _ in recipients])
            )
        )
    }
    payload = build_order_created_data(order)
    page = order_created_pagepath(order.id)
    for user_id, _ in recipients:
        binding = bindings.get(user_id)
        db.add(
            WechatNotification(
                kind=KIND_ORDER_CREATED,
                order_id=order.id,
                user_id=user_id,
                to_openid=binding.openid if binding is not None else None,
                template_id=settings.wechat_oa_template_id,
                page=page,
                payload=payload,
                client_msg_id=f"{KIND_ORDER_CREATED}:{order.id}:{user_id}",
                status=STATUS_PENDING if binding is not None else STATUS_SKIPPED,
                error_code=None if binding is not None else "NO_BINDING",
                error_msg=None if binding is not None else "员工未绑定服务号微信",
            )
        )
    db.flush()
    return len(recipients)


def drain_pending(db: Session | None = None) -> int:
    """认领到期记录并下发；返回处理条数。异常全部在内部消化。"""
    if not settings.wechat_oa_enabled:
        return 0
    if db is not None:
        return _drain(db)
    with SessionLocal() as session:
        return _drain(session)


def _drain(db: Session) -> int:
    rows = list(
        db.scalars(
            select(WechatNotification)
            .where(
                WechatNotification.status == STATUS_PENDING,
                WechatNotification.next_attempt_at <= func.now(),
            )
            .order_by(WechatNotification.id)
            .limit(settings.wechat_oa_batch_size)
            .with_for_update(skip_locked=True)
        )
    )
    for row in rows:
        _send_one(db, row)
    if rows:
        db.commit()
    return len(rows)


def _send_one(db: Session, row: WechatNotification) -> None:
    if not row.to_openid:
        # 理论不可达（未绑定写 skipped）；防御性兜底，避免对微信发空 openid。
        _record_failure(db, row, "NO_OPENID", "缺少 openid", retryable=False, unsubscribed=False)
        return
    # 小程序 AppID 不入库：优先 OA 专用配置，留空回退小程序登录用配置（同一小程序）。
    miniprogram_appid = settings.wechat_oa_miniprogram_appid or settings.wechat_miniapp_appid
    body: dict[str, Any] = {
        "touser": row.to_openid,
        "template_id": row.template_id,
        "data": row.payload,
        "client_msg_id": row.client_msg_id,
    }
    if miniprogram_appid:
        body["miniprogram"] = {
            "appid": miniprogram_appid,
            "pagepath": row.page or settings.wechat_oa_miniprogram_page,
        }
    try:
        try:
            send_template_message(body)
        except WechatApiError as exc:
            if exc.errcode != INVALID_PAGEPATH_ERRCODE:
                raise
            # 40165 invalid weapp pagepath：正式版小程序里没有这个页面（或未发布）。
            # 消息本身有效，降级为不带跳转再发一次，保证跟单人至少收到提醒。
            logger.warning(
                "服务号模板消息跳转路径无效，降级为无跳转发送 order_id=%s page=%s：%s",
                row.order_id,
                row.page,
                exc.errmsg,
            )
            fallback_body = {key: value for key, value in body.items() if key != "miniprogram"}
            send_template_message(fallback_body)
            row.status = STATUS_SENT
            row.sent_at = datetime.now(UTC)
            row.error_code = None
            row.error_msg = "跳转路径无效（40165），已降级为无跳转发送"
            return
    except WechatApiError as exc:
        _record_failure(
            db,
            row,
            str(exc.errcode),
            exc.errmsg,
            retryable=exc.errcode in RETRY_ERRCODES,
            unsubscribed=exc.errcode in UNSUBSCRIBE_ERRCODES,
        )
    except WechatTransportError as exc:
        _record_failure(db, row, "NETWORK", str(exc), retryable=True, unsubscribed=False)
    except Exception as exc:  # 兜底：单条异常不能让整批停滞在 pending 而无痕迹
        logger.warning(
            "服务号模板消息未预期异常 order_id=%s user_id=%s",
            row.order_id,
            row.user_id,
            exc_info=True,
        )
        _record_failure(db, row, "EXCEPTION", str(exc), retryable=True, unsubscribed=False)
    else:
        row.status = STATUS_SENT
        row.sent_at = datetime.now(UTC)
        row.error_code = None
        row.error_msg = None


def _record_failure(
    db: Session,
    row: WechatNotification,
    error_code: str,
    error_msg: str,
    *,
    retryable: bool,
    unsubscribed: bool,
) -> None:
    row.error_code = error_code[:16]
    row.error_msg = (error_msg or "")[:500]
    row.attempts += 1
    if unsubscribed:
        _mark_unsubscribed(db, row.user_id)
    if retryable and row.attempts < MAX_ATTEMPTS:
        delay = RETRY_DELAYS_SECONDS[row.attempts - 1]
        row.status = STATUS_PENDING
        row.next_attempt_at = datetime.now(UTC) + timedelta(seconds=delay)
        return
    row.status = STATUS_FAILED
    metrics.incr(metrics.WECHAT_SEND_FAILED)
    if not unsubscribed:
        logger.warning(
            "服务号模板消息下发失败 order_id=%s user_id=%s code=%s %s",
            row.order_id,
            row.user_id,
            error_code,
            error_msg,
        )


def _mark_unsubscribed(db: Session, user_id: int) -> None:
    binding = db.scalar(select(UserWechatBinding).where(UserWechatBinding.user_id == user_id))
    if binding is None:
        return
    set_subscribed(db, binding, subscribed=False)


def list_notifications(
    db: Session,
    *,
    order_id: int | None = None,
    status: str | None = None,
    limit: int = 200,
) -> list[dict[str, Any]]:
    """下发记录（验收与运营排查）：按单查「谁收到/谁没绑定」。"""
    conditions = []
    if order_id is not None:
        conditions.append(WechatNotification.order_id == order_id)
    if status:
        conditions.append(WechatNotification.status == status)
    stmt = (
        select(WechatNotification, User.name)
        .outerjoin(User, User.id == WechatNotification.user_id)
        .where(*conditions)
        .order_by(WechatNotification.id.desc())
        .limit(limit)
    )
    return [
        {
            "id": row.id,
            "kind": row.kind,
            "order_id": row.order_id,
            "user_id": row.user_id,
            "user_name": user_name or "",
            "status": row.status,
            "attempts": row.attempts,
            "error_code": row.error_code,
            "error_msg": row.error_msg,
            "sent_at": row.sent_at,
            "created_at": row.created_at,
        }
        for row, user_name in db.execute(stmt).all()
    ]
