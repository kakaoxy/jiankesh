"""审计写入：统一入口 `write_audit` 与兼容包装 `record_audit`。"""

import logging
from typing import Any, Literal

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.audit_actions import AUDIT_ACTIONS
from app.models.audit_log import AuditLog
from app.models.user import User

logger = logging.getLogger(__name__)

AuditResult = Literal["success", "failure"]

_SENSITIVE_KEY_PARTS = ("password", "phone", "id_card", "bank_card", "token", "cookie")
_MASK = "***"


def _is_sensitive_key(key: str) -> bool:
    lowered = key.lower()
    return any(part in lowered for part in _SENSITIVE_KEY_PARTS)


def _sanitize(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            key: (_MASK if _is_sensitive_key(str(key)) else _sanitize(item))
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_sanitize(item) for item in value]
    return value


def sanitize_snapshot(value: dict[str, Any] | None) -> dict[str, Any] | None:
    """递归脱敏敏感键（幂等：已是 `***` 的值保持不变）。"""
    if value is None:
        return None
    return _sanitize(value)


def write_audit(
    db: Session,
    *,
    actor: User | None,
    module: str | None,
    action_code: str,
    result: AuditResult,
    request: Request | None = None,
    object_type: str | None = None,
    object_id: str | None = None,
    object_name: str | None = None,
    detail_summary: str | None = None,
    failure_reason: str | None = None,
    before_json: dict[str, Any] | None = None,
    after_json: dict[str, Any] | None = None,
) -> None:
    """写入审计日志（只 add 不 commit，事务由调用方控制）。"""
    meta = AUDIT_ACTIONS.get(action_code)
    if meta is None:
        logger.warning("未登记的审计动作: %s", action_code)
        action, sensitive, fallback_module = action_code, False, "系统管理"
    else:
        action, sensitive, fallback_module = meta.label, meta.sensitive, meta.module

    if request is None:
        ip, request_id, user_agent = "system", "-", None
    else:
        client = request.client
        ip = client.host if client and client.host else "unknown"
        request_id = getattr(request.state, "request_id", None) or "-"
        user_agent = request.headers.get("user-agent")

    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            actor_name=actor.name if actor else None,
            module=module or fallback_module,
            action=action,
            action_code=action_code,
            sensitive=sensitive,
            object_type=object_type,
            object_id=object_id,
            object_name=object_name[:100] if object_name else None,
            ip=ip,
            user_agent=user_agent[:255] if user_agent else None,
            result=result,
            failure_reason=failure_reason[:100] if failure_reason else None,
            detail_summary=detail_summary[:255] if detail_summary else None,
            request_id=request_id,
            # 调用方已按业务规则脱敏（如 mask_phone）；读取侧再统一过
            # `sanitize_snapshot`（§5.3），避免二次遮蔽已脱敏的展示值。
            before_json=before_json,
            after_json=after_json,
        )
    )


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
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> None:
    """阶段 2–4 的调用入口（兼容包装，内部委托 `write_audit`）。"""
    del sensitive  # 敏感位以字典为准（§4.2）
    write_audit(
        db,
        actor=actor,
        module=None,
        action_code=action_code,
        result=result,
        request=request,
        object_type=object_type,
        object_id=object_id,
        object_name=object_name,
        detail_summary=detail_summary,
        failure_reason=failure_reason,
        before_json=before,
        after_json=after,
    )
