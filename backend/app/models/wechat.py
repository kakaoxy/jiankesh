"""服务号微信通知模型（042）：员工绑定关系 + 报单等下发的 outbox 记录。

关联全部使用逻辑外键（`xxx_id: int`），不建数据库外键约束（BE-03）。
"""

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class UserWechatBinding(Base):
    """员工 ↔ 认证服务号 openid，1:1；替换绑定时覆盖同一行。"""

    __tablename__ = "user_wechat_binding"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, nullable=False, unique=True)
    openid: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    unionid: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # unknown（未校验）/ subscribed（已关注）/ unsubscribed（未关注或已取关）
    subscribe_status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="unknown", server_default="unknown"
    )
    subscribe_checked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class WechatNotification(Base):
    """一次下发的完整快照：报单事务内写入，后台循环认领后发送。"""

    __tablename__ = "wechat_notification"
    __table_args__ = (
        Index("ix_wechat_notification_status_due", "status", "next_attempt_at"),
        Index("ix_wechat_notification_order", "order_id"),
        Index("ix_wechat_notification_user", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    order_id: Mapped[int] = mapped_column(Integer, nullable=False)
    user_id: Mapped[int] = mapped_column(Integer, nullable=False)
    # skipped 记录（未绑定）没有收件 openid，保持可空以便留痕。
    to_openid: Mapped[str | None] = mapped_column(String(64), nullable=True)
    template_id: Mapped[str] = mapped_column(String(128), nullable=False)
    page: Mapped[str | None] = mapped_column(String(255), nullable=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    # 确定性消息 ID：同时用于微信侧 10 分钟防重与本地唯一约束。
    client_msg_id: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    # pending（待发）/ sent（已发）/ failed（终态失败）/ skipped（跳过并记录原因）
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="pending", server_default="pending"
    )
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    next_attempt_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    error_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    error_msg: Mapped[str | None] = mapped_column(Text, nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
