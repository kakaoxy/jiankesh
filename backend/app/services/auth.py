import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import metrics
from app.core.config import settings
from app.core.errors import AppError
from app.core.permissions import ALL_SYSTEM_PERMISSION_KEYS, ordered_scopes
from app.core.security import (
    change_password_limiter,
    change_phone_limiter,
    dummy_password_hash,
    generate_session_token,
    hash_password,
    hash_session_token,
    login_key_hash,
    mask_phone,
    validate_password,
    verify_password,
)
from app.models.department import Department
from app.models.login_attempt import AuthLoginAttempt
from app.models.role import Role, RolePermission, UserRole
from app.models.session import AuthSession
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordResponse,
    ChangePhoneResponse,
    DepartmentRef,
    LoginResponse,
    LoginUser,
    MeResponse,
    RoleRef,
)
from app.services.audit import record_audit

logger = logging.getLogger(__name__)

MSG_INVALID_CREDENTIALS = "账号或密码错误"
MSG_DETAIL_INVALID = "账号或密码错误"
SESSION_LAST_SEEN_THROTTLE = timedelta(minutes=5)


@dataclass(slots=True)
class CurrentUser:
    id: int
    name: str
    account: str
    phone: str
    department_id: int
    department_name: str
    roles: list[RoleRef]
    effective_scopes: list[str]
    permissions: set[str]
    must_change_password: bool
    last_login_at: datetime | None
    session_id: uuid.UUID

    @property
    def role_codes(self) -> list[str]:
        return [role.code for role in self.roles]


@dataclass(slots=True)
class LoginResult:
    response: LoginResponse
    token: str
    max_age: int | None
    expires_at: datetime


def _client_ip(request: Request) -> str:
    return request.client.host if request.client and request.client.host else "unknown"


def extract_session_token(request: Request) -> str | None:
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        return token
    authorization = request.headers.get("authorization", "")
    scheme, _, value = authorization.partition(" ")
    if scheme.lower() == "bearer" and value:
        return value.strip()
    return None


def _role_context(db: Session, user_id: int) -> tuple[list[RoleRef], list[str], set[str]]:
    rows = db.execute(
        select(Role.id, Role.code, Role.name, Role.data_scope)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(UserRole.user_id == user_id)
        .order_by(Role.id)
    ).all()
    roles = [
        RoleRef(id=row.id, code=row.code, name=row.name, data_scope=row.data_scope) for row in rows
    ]
    is_admin = any(row.code == "admin" for row in rows)
    scopes: set[str] = {row.data_scope for row in rows if row.data_scope}
    permissions: set[str] = set()
    role_ids = [row.id for row in rows]
    if role_ids:
        permissions = set(
            db.scalars(
                select(RolePermission.permission_key).where(RolePermission.role_id.in_(role_ids))
            ).all()
        )
    if is_admin:
        # 文档 §7.3：管理员权限取并集后再叠加全部 system.*，不依赖 role_permissions 存量。
        permissions.update(ALL_SYSTEM_PERMISSION_KEYS)
    return roles, ordered_scopes(scopes), permissions


def _department_name(db: Session, department_id: int) -> str:
    name = db.scalar(select(Department.name).where(Department.id == department_id))
    return name or ""


def _build_login_user(db: Session, user: User) -> LoginUser:
    roles, scopes, permissions = _role_context(db, user.id)
    return LoginUser(
        id=user.id,
        name=user.name,
        account=user.account,
        phone_masked=mask_phone(user.phone),
        department=DepartmentRef(
            id=user.department_id, name=_department_name(db, user.department_id)
        ),
        roles=roles,
        effective_scopes=scopes,
        permissions=sorted(permissions),
    )


def _session_window(remember: bool) -> tuple[datetime, int | None]:
    now = datetime.now(UTC)
    if remember:
        return (
            now + timedelta(days=settings.session_remember_days),
            settings.session_remember_days * 86400,
        )
    return now + timedelta(hours=settings.session_hours), None


def _count_recent_failures(
    db: Session,
    *,
    user_id: int | None,
    login_key: str,
    window_start: datetime,
) -> int:
    condition = (
        AuthLoginAttempt.user_id == user_id
        if user_id is not None
        else AuthLoginAttempt.login_key_hash == login_key
    )
    return (
        db.scalar(
            select(func.count())
            .select_from(AuthLoginAttempt)
            .where(
                condition,
                AuthLoginAttempt.success.is_(False),
                AuthLoginAttempt.attempted_at >= window_start,
            )
        )
        or 0
    )


def _record_attempt(
    db: Session,
    *,
    user_id: int | None,
    login_key: str,
    ip: str,
    success: bool,
    attempted_at: datetime,
) -> None:
    db.add(
        AuthLoginAttempt(
            user_id=user_id,
            login_key_hash=login_key,
            ip=ip,
            success=success,
            attempted_at=attempted_at,
        )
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

    expires_at, max_age = _session_window(remember)
    token, token_hash = generate_session_token()
    db.add(
        AuthSession(
            token_hash=token_hash,
            user_id=user.id,
            expires_at=expires_at,
            last_seen_at=now,
            ip=ip,
            user_agent=(request.headers.get("user-agent") or "")[:255] or None,
        )
    )
    _record_attempt(
        db,
        user_id=user.id,
        login_key=login_key,
        ip=ip,
        success=True,
        attempted_at=now,
    )
    user.locked_until = None
    user.last_login_at = now
    record_audit(
        db,
        request,
        action_code="auth.login",
        result="success",
        actor=user,
        detail_summary="登录成功",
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


def logout(db: Session, request: Request) -> None:
    """退出登录：删除当前会话；未登录也按成功处理（幂等）。"""
    token = extract_session_token(request)
    if not token:
        return
    session = db.execute(
        select(AuthSession).where(AuthSession.token_hash == hash_session_token(token))
    ).scalar_one_or_none()
    if session is not None:
        db.delete(session)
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
