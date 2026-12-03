import logging
from typing import Literal

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.audit_actions import AUDIT_ACTIONS
from app.models.audit_log import AuditLog
from app.models.user import User

logger = logging.getLogger(__name__)

AuditResult = Literal["success", "failure"]


def record_audit(
    db: Session,
    request: Request,
    *,
    action_code: str,
    result: AuditResult,
    actor: User | None = None,
    failure_reason: str | None = None,
    detail_summary: str | None = None,
    object_type: str | None = None,
    object_id: str | None = None,
    object_name: str | None = None,
    sensitive: bool | None = None,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    """写入审计日志（只 add 不 commit，由业务 Service 统一提交事务）。"""
    meta = AUDIT_ACTIONS.get(action_code)
    if meta is None:
        logger.warning("未登记的审计动作: %s", action_code)
        module, action, default_sensitive = "系统管理", action_code, False
    else:
        module, action, default_sensitive = meta.module, meta.label, meta.sensitive

    client = request.client
    ip = client.host if client and client.host else "unknown"
    request_id = getattr(request.state, "request_id", None) or "-"
    user_agent = request.headers.get("user-agent")
    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            actor_name=actor.name if actor else None,
            module=module,
            action=action,
            action_code=action_code,
            sensitive=default_sensitive if sensitive is None else sensitive,
            object_type=object_type,
            object_id=object_id,
            object_name=object_name,
            ip=ip,
            user_agent=user_agent[:255] if user_agent else None,
            result=result,
            failure_reason=failure_reason,
            detail_summary=detail_summary,
            request_id=request_id,
            before_json=before,
            after_json=after,
        )
    )
