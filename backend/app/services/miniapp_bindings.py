"""小程序微信绑定关系的读写与撤销（供认证、用户管理共用）。"""

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import MiniappWechatBinding


def get_binding_by_user(db: Session, user_id: int) -> MiniappWechatBinding | None:
    return db.scalar(select(MiniappWechatBinding).where(MiniappWechatBinding.user_id == user_id))


def get_binding_by_openid(db: Session, openid: str) -> MiniappWechatBinding | None:
    return db.scalar(select(MiniappWechatBinding).where(MiniappWechatBinding.openid == openid))


def delete_binding_for_user(db: Session, user_id: int) -> str | None:
    """删除本人绑定并返回被删除的 openid（未绑定返回 None）；调用方负责提交事务。"""
    return db.scalar(
        delete(MiniappWechatBinding)
        .where(MiniappWechatBinding.user_id == user_id)
        .returning(MiniappWechatBinding.openid)
    )
