"""认证与会话服务。

登录流程在 `auth_login.py`，当前用户类型与角色上下文等公共辅助在 `auth_common.py`；
此处统一再导出，保证 `from app.services.auth import ...` 的导入路径与调用方不变。
"""

from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.security import (
    change_password_limiter,
    change_phone_limiter,
    hash_password,
    hash_session_token,
    mask_phone,
    validate_password,
    verify_password,
)
from app.models.login_attempt import AuthLoginAttempt
from app.models.session import AuthSession
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordResponse,
    ChangePhoneResponse,
    DepartmentRef,
    LoginUser,
    MeResponse,
)
from app.services.audit import record_audit
from app.services.auth_common import (
    MSG_DETAIL_INVALID,
    MSG_INVALID_CREDENTIALS,
    SESSION_LAST_SEEN_THROTTLE,
    CurrentUser,
    LoginResult,
    _department_name,
    _role_context,
)
from app.services.auth_login import authenticate
from app.services.miniapp_bindings import delete_binding_for_user
from app.services.wechat.binding import mask_openid

__all__ = [
    "MSG_DETAIL_INVALID",
    "MSG_INVALID_CREDENTIALS",
    "SESSION_LAST_SEEN_THROTTLE",
    "CurrentUser",
    "LoginResult",
    "authenticate",
    "build_me",
    "change_password",
    "change_phone",
    "cleanup_expired_sessions",
    "extract_session_token",
    "get_current_user",
    "logout",
]


def extract_session_token(request: Request) -> str | None:
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        return token
    authorization = request.headers.get("authorization", "")
    scheme, _, value = authorization.partition(" ")
    if scheme.lower() == "bearer" and value:
        return value.strip()
    return None


def get_current_user(db: Session, request: Request) -> CurrentUser:
    """解析 Cookie/Bearer → 校验会话与用户状态 → 组装权限上下文。"""
    token = extract_session_token(request)
    if not token:
        raise AppError("未登录或登录已过期", code=40101, status_code=401)
    session = db.execute(
        select(AuthSession).where(
            AuthSession.token_hash == hash_session_token(token),
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > datetime.now(UTC),
        )
    ).scalar_one_or_none()
    if session is None:
        raise AppError("未登录或登录已过期", code=40101, status_code=401)

    user = db.get(User, session.user_id)
    if user is None or user.status != "active":
        raise AppError("未登录或登录已过期", code=40101, status_code=401)

    now = datetime.now(UTC)
    if session.last_seen_at is None or now - session.last_seen_at >= SESSION_LAST_SEEN_THROTTLE:
        session.last_seen_at = now
        db.commit()

    roles, scopes, permissions = _role_context(db, user.id)
    return CurrentUser(
        id=user.id,
        name=user.name,
        account=user.account,
        phone=mask_phone(user.phone),
        department_id=user.department_id,
        department_name=_department_name(db, user.department_id),
        roles=roles,
        effective_scopes=scopes,
        permissions=permissions,
        must_change_password=user.must_change_password,
        last_login_at=user.last_login_at,
        session_id=session.id,
    )


def build_me(current: CurrentUser) -> MeResponse:
    return MeResponse(
        user=LoginUser(
            id=current.id,
            name=current.name,
            account=current.account,
            phone_masked=current.phone,
            department=DepartmentRef(id=current.department_id, name=current.department_name),
            roles=current.roles,
            effective_scopes=current.effective_scopes,
            permissions=sorted(current.permissions),
        ),
        must_change_password=current.must_change_password,
        last_login_at=current.last_login_at,
    )


def change_password(
    db: Session,
    request: Request,
    current: CurrentUser,
    *,
    current_password: str,
    new_password: str,
) -> ChangePasswordResponse:
    limiter_key = f"change_password:{current.id}"
    if not change_password_limiter.allow(
        limiter_key,
        settings.auth_change_password_rate_limit,
        settings.auth_change_password_rate_window_minutes * 60,
    ):
        raise AppError("操作过于频繁，请稍后重试", code=42901, status_code=429)

    user = db.get(User, current.id)
    if user is None or user.status != "active":
        raise AppError("未登录或登录已过期", code=40101, status_code=401)
    if not verify_password(current_password, user.password_hash):
        raise AppError(
            "当前密码不正确",
            code=42201,
            status_code=422,
            field_errors={"current_password": "当前密码不正确"},
        )

    rule_error = validate_password(new_password, user.account)
    if rule_error:
        raise AppError(
            rule_error, code=42201, status_code=422, field_errors={"new_password": rule_error}
        )
    if verify_password(new_password, user.password_hash):
        raise AppError(
            "新密码不能与当前密码相同",
            code=42201,
            status_code=422,
            field_errors={"new_password": "新密码不能与当前密码相同"},
        )

    now = datetime.now(UTC)
    user.password_hash = hash_password(new_password)
    user.must_change_password = False
    db.execute(
        update(AuthSession)
        .where(
            AuthSession.user_id == user.id,
            AuthSession.id != current.session_id,
            AuthSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    unbound_openid = delete_binding_for_user(db, user.id)
    record_audit(
        db,
        request,
        action_code="auth.change_password",
        result="success",
        actor=user,
        object_type="user",
        object_id=str(user.id),
        object_name=user.name,
        detail_summary="修改密码",
        sensitive=True,
    )
    if unbound_openid is not None:
        record_audit(
            db,
            request,
            action_code="auth.wechat_unbind",
            result="success",
            actor=user,
            object_type="user",
            object_id=str(user.id),
            object_name=user.name,
            detail_summary="修改密码解除小程序微信",
            after={"openid_masked": mask_openid(unbound_openid)},
        )
    db.commit()
    return ChangePasswordResponse(ok=True, must_change_password=False)


def change_phone(
    db: Session,
    request: Request,
    current: CurrentUser,
    *,
    phone: str,
) -> ChangePhoneResponse:
    """本人修改联系手机号：无需验证码，重复输入由前端保证；手机号全局唯一。"""
    limiter_key = f"change_phone:{current.id}"
    if not change_phone_limiter.allow(
        limiter_key,
        settings.auth_change_phone_rate_limit,
        settings.auth_change_phone_rate_window_minutes * 60,
    ):
        raise AppError("操作过于频繁，请稍后重试", code=42901, status_code=429)

    user = db.get(User, current.id)
    if user is None or user.status != "active":
        raise AppError("未登录或登录已过期", code=40101, status_code=401)
    if user.phone == phone:
        raise AppError(
            "新手机号不能与当前手机号相同",
            code=42201,
            status_code=422,
            field_errors={"phone": "新手机号不能与当前手机号相同"},
        )
    if db.scalar(select(User.id).where(User.phone == phone, User.id != user.id)) is not None:
        raise AppError(
            "该手机号已被使用",
            code=40902,
            status_code=409,
            field_errors={"phone": "该手机号已被使用"},
        )

    before_phone = mask_phone(user.phone)
    user.phone = phone
    record_audit(
        db,
        request,
        action_code="auth.change_phone",
        result="success",
        actor=user,
        object_type="user",
        object_id=str(user.id),
        object_name=user.name,
        detail_summary="修改手机号",
        before={"phone": before_phone},
        after={"phone": mask_phone(phone)},
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            "该手机号已被使用",
            code=40902,
            status_code=409,
            field_errors={"phone": "该手机号已被使用"},
        ) from None
    return ChangePhoneResponse(ok=True)


def logout(db: Session, request: Request, *, unbind_wechat: bool = False) -> None:
    """退出登录：删除当前会话；未登录也按成功处理（幂等）。"""
    token = extract_session_token(request)
    if not token:
        return
    session = db.execute(
        select(AuthSession).where(AuthSession.token_hash == hash_session_token(token))
    ).scalar_one_or_none()
    if session is not None:
        user_id = session.user_id
        db.delete(session)
        if unbind_wechat:
            unbound_openid = delete_binding_for_user(db, user_id)
            if unbound_openid is not None:
                user = db.get(User, user_id)
                if user is not None:
                    record_audit(
                        db,
                        request,
                        action_code="auth.wechat_unbind",
                        result="success",
                        actor=user,
                        object_type="user",
                        object_id=str(user_id),
                        object_name=user.name,
                        detail_summary="退出登录解除小程序微信",
                        after={"openid_masked": mask_openid(unbound_openid)},
                    )
        db.commit()


SESSION_RETENTION = timedelta(days=7)


def cleanup_expired_sessions(db: Session) -> tuple[int, int]:
    """清理过期 7 天以上的会话与超过 24h 的登录尝试记录，返回 (sessions, attempts)。"""
    now = datetime.now(UTC)
    sessions_deleted = (
        db.execute(
            delete(AuthSession).where(AuthSession.expires_at < now - SESSION_RETENTION)
        ).rowcount
        or 0
    )
    attempts_deleted = (
        db.execute(
            delete(AuthLoginAttempt).where(
                AuthLoginAttempt.attempted_at < now - timedelta(hours=24)
            )
        ).rowcount
        or 0
    )
    db.commit()
    return sessions_deleted, attempts_deleted
