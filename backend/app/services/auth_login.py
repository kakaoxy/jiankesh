"""登录流程（限流 → 账号锁定 → 密码校验 → 状态校验 → 创建会话与审计）。

登录失败计数、会话窗口与角色上下文等公共辅助见 `auth_common.py`，对外统一由
`app.services.auth` 再导出，保持既有调用方与导入路径不变。
"""

from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core import metrics
from app.core.config import settings
from app.core.errors import AppError
from app.core.security import (
    dummy_password_hash,
    generate_session_token,
    login_key_hash,
    verify_password,
)
from app.models.login_attempt import AuthLoginAttempt
from app.models.session import AuthSession
from app.models.user import User
from app.schemas.auth import LoginResponse
from app.services.audit import record_audit
from app.services.auth_common import (
    MSG_DETAIL_INVALID,
    MSG_INVALID_CREDENTIALS,
    LoginResult,
    _build_login_user,
    _client_ip,
    _count_recent_failures,
    _record_attempt,
    _session_window,
)


def issue_session(
    db: Session,
    request: Request,
    user: User,
    *,
    remember: bool,
    audit_action: str,
    detail_summary: str,
) -> LoginResult:
    """为已校验的用户签发会话并提交；密码登录与微信快捷登录共用。"""
    now = datetime.now(UTC)
    expires_at, max_age = _session_window(remember)
    token, token_hash = generate_session_token()
    db.add(
        AuthSession(
            token_hash=token_hash,
            user_id=user.id,
            expires_at=expires_at,
            last_seen_at=now,
            ip=_client_ip(request),
            user_agent=(request.headers.get("user-agent") or "")[:255] or None,
        )
    )
    user.last_login_at = now
    record_audit(
        db,
        request,
        action_code=audit_action,
        result="success",
        actor=user,
        detail_summary=detail_summary,
    )
    db.commit()
    return LoginResult(
        response=LoginResponse(
            user=_build_login_user(db, user),
            expires_at=expires_at,
            must_change_password=user.must_change_password,
        ),
        token=token,
        max_age=max_age,
        expires_at=expires_at,
    )


def authenticate(
    db: Session,
    request: Request,
    *,
    account: str,
    password: str,
    remember: bool,
) -> LoginResult:
    """登录：限流 → 账号锁定 → 密码校验 → 状态校验 → 创建会话与审计。"""
    now = datetime.now(UTC)
    account = account.strip()
    login_key = login_key_hash(account)
    ip = _client_ip(request)
    rate_window_start = now - timedelta(minutes=settings.auth_login_rate_window_minutes)

    recent_ip_failures = (
        db.scalar(
            select(func.count())
            .select_from(AuthLoginAttempt)
            .where(
                AuthLoginAttempt.ip == ip,
                AuthLoginAttempt.login_key_hash == login_key,
                AuthLoginAttempt.success.is_(False),
                AuthLoginAttempt.attempted_at >= rate_window_start,
            )
        )
        or 0
    )
    if recent_ip_failures >= settings.auth_login_rate_limit:
        record_audit(
            db,
            request,
            action_code="auth.login_failed",
            result="failure",
            failure_reason="rate_limited",
            detail_summary="登录请求过于频繁",
        )
        db.commit()
        metrics.incr(metrics.LOGIN_FAILED)
        raise AppError(
            f"登录失败次数过多，请 {settings.auth_login_rate_window_minutes} 分钟后重试",
            code=42901,
            status_code=429,
        )

    normalized = account.casefold()
    user = db.execute(
        select(User)
        .where(or_(func.lower(User.account) == normalized, User.phone == account))
        .with_for_update()
    ).scalar_one_or_none()

    if user is not None and user.locked_until is not None and user.locked_until > now:
        _record_attempt(
            db,
            user_id=user.id,
            login_key=login_key,
            ip=ip,
            success=False,
            attempted_at=now,
        )
        record_audit(
            db,
            request,
            action_code="auth.login_failed",
            result="failure",
            actor=user,
            failure_reason="locked",
            detail_summary=MSG_DETAIL_INVALID,
        )
        db.commit()
        metrics.incr(metrics.LOGIN_FAILED)
        raise AppError(
            f"账号已锁定，请 {settings.auth_lock_minutes} 分钟后重试",
            code=42301,
            status_code=423,
        )

    stored_hash = user.password_hash if user is not None else dummy_password_hash()
    password_ok = verify_password(password, stored_hash)

    if user is None or not password_ok:
        failure_count = 0
        if user is not None:
            failure_count = _count_recent_failures(
                db,
                user_id=user.id,
                login_key=login_key,
                window_start=rate_window_start,
            )
        _record_attempt(
            db,
            user_id=user.id if user else None,
            login_key=login_key,
            ip=ip,
            success=False,
            attempted_at=now,
        )
        locked = False
        if user is not None and failure_count + 1 >= settings.auth_max_failed_attempts:
            user.locked_until = now + timedelta(minutes=settings.auth_lock_minutes)
            locked = True
        record_audit(
            db,
            request,
            action_code="auth.login_failed",
            result="failure",
            actor=user,
            failure_reason="locked" if locked else "invalid_password",
            detail_summary=MSG_DETAIL_INVALID,
        )
        db.commit()
        metrics.incr(metrics.LOGIN_FAILED)
        if locked:
            raise AppError(
                f"账号已锁定，请 {settings.auth_lock_minutes} 分钟后重试",
                code=42301,
                status_code=423,
            )
        raise AppError(MSG_INVALID_CREDENTIALS, code=40102, status_code=401)

    if user.status != "active":
        _record_attempt(
            db,
            user_id=user.id,
            login_key=login_key,
            ip=ip,
            success=False,
            attempted_at=now,
        )
        record_audit(
            db,
            request,
            action_code="auth.login_failed",
            result="failure",
            actor=user,
            failure_reason="disabled",
            detail_summary=MSG_DETAIL_INVALID,
        )
        db.commit()
        metrics.incr(metrics.LOGIN_FAILED)
        raise AppError(MSG_INVALID_CREDENTIALS, code=40102, status_code=401)

    _record_attempt(
        db,
        user_id=user.id,
        login_key=login_key,
        ip=ip,
        success=True,
        attempted_at=now,
    )
    user.locked_until = None
    return issue_session(
        db,
        request,
        user,
        remember=remember,
        audit_action="auth.login",
        detail_summary="登录成功",
    )
