"""服务号微信通知契约（042）。"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

SubscribeStatus = Literal["unknown", "subscribed", "unsubscribed"]
NotificationStatus = Literal["pending", "sent", "failed", "skipped"]


class WechatBindingStatus(BaseModel):
    """小程序「我的」与 H5 绑定页共用的状态。"""

    bound: bool
    openid_masked: str | None = None
    subscribe_status: SubscribeStatus = "unknown"
    # 服务号通知总开关与模板是否就绪：未就绪时页面给出「暂未开放」而不是假成功。
    enabled: bool
    template_ready: bool


class WechatBindTicketResponse(BaseModel):
    """一次性绑定链接（5 分钟有效），小程序用 web-view 打开。"""

    url: str


class WechatSubscribeRefreshResponse(BaseModel):
    subscribe_status: SubscribeStatus


class WechatNotificationItem(BaseModel):
    id: int
    kind: str
    order_id: int
    user_id: int
    user_name: str
    status: NotificationStatus
    attempts: int
    error_code: str | None = None
    error_msg: str | None = None
    sent_at: datetime | None = None
    created_at: datetime


class WechatNotificationListResponse(BaseModel):
    items: list[WechatNotificationItem]
