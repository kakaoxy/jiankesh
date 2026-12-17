"""服务号微信通知服务包（042）：绑定、票据、模板内容、下发。Router 只依赖本模块。"""

from app.services.wechat.binding import (
    bind_by_auth_code,
    bind_openid,
    get_binding,
    mask_openid,
    refresh_subscribe_status,
    refresh_subscribe_status_for_user,
    set_subscribed,
)
from app.services.wechat.client import (
    WechatApiError,
    WechatTransportError,
    build_authorize_url,
    create_temp_qrcode,
    exchange_code_for_openid,
    reset_token_cache,
    showqrcode_url,
)
from app.services.wechat.event import (
    PushError,
    handle_event,
    parse_incoming,
    verify_signature,
)
from app.services.wechat.notify import (
    STATUS_FAILED,
    STATUS_PENDING,
    STATUS_SENT,
    STATUS_SKIPPED,
    drain_pending,
    enqueue_order_created,
    follow_up_recipients,
    list_notifications,
)
from app.services.wechat.payload import build_order_created_data
from app.services.wechat.ticket import (
    TICKET_TTL_SECONDS,
    TicketError,
    issue_state,
    issue_ticket,
    verify_state,
    verify_ticket,
)

__all__ = [
    "TICKET_TTL_SECONDS",
    "PushError",
    "STATUS_FAILED",
    "STATUS_PENDING",
    "STATUS_SENT",
    "STATUS_SKIPPED",
    "TicketError",
    "WechatApiError",
    "WechatTransportError",
    "bind_by_auth_code",
    "bind_openid",
    "build_authorize_url",
    "build_order_created_data",
    "create_temp_qrcode",
    "drain_pending",
    "enqueue_order_created",
    "exchange_code_for_openid",
    "follow_up_recipients",
    "get_binding",
    "handle_event",
    "issue_state",
    "issue_ticket",
    "list_notifications",
    "mask_openid",
    "parse_incoming",
    "refresh_subscribe_status",
    "refresh_subscribe_status_for_user",
    "reset_token_cache",
    "set_subscribed",
    "showqrcode_url",
    "verify_signature",
    "verify_state",
    "verify_ticket",
]
