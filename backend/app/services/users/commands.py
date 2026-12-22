"""用户写操作：创建、编辑、角色替换、启停、重置密码。"""

from fastapi import Request
from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.security import hash_password, mask_phone, validate_password
from app.models.role import UserRole
from app.models.user import User
from app.schemas.user import ResetPasswordResponse, UserCreate, UserResponse, UserUpdate
from app.services.audit import record_audit
from app.services.auth import CurrentUser
from app.services.miniapp_bindings import delete_binding_for_user
from app.services.users.common import (
    MSG_SELF_ROLE_OR_DEPT,
    _actor,
    _assert_account_available,
    _assert_last_admin_survives,
    _assert_phone_available,
    _client_ip,
    _generate_temporary_password,
    _resolve_department,
    _resolve_roles,
    _revoke_sessions,
    _roles_map,
    _single_response,
    _user_or_404,
    assert_department_in_scope,
    assert_user_in_scope,
    reset_password_limiter,
)
from app.services.wechat.binding import mask_openid


def create_user(
    db: Session,
    request: Request,
    current: CurrentUser,
    payload: UserCreate,
) -> UserResponse:
    account = payload.account.strip()
    phone = payload.phone.strip()
    name = payload.name.strip()
    _assert_account_available(db, account)
    _assert_phone_available(db, phone)
    _resolve_department(db, payload.department_id)
    assert_department_in_scope(db, current, payload.department_id)
    roles = _resolve_roles(db, current, payload.role_ids)
    rule_error = validate_password(payload.initial_password, account)
    if rule_error:
        raise AppError(
            rule_error, code=42201, status_code=422, field_errors={"initial_password": rule_error}
        )

    user = User(
        name=name,
        account=account,
        phone=phone,
        password_hash=hash_password(payload.initial_password),
        department_id=payload.department_id,
        status="active" if payload.enabled else "pending",
        must_change_password=True,
        remark=payload.remark.strip() if payload.remark else None,
    )
    db.add(user)
    db.flush()
    db.add_all([UserRole(user_id=user.id, role_id=role.id) for role in roles])
    record_audit(
        db,
        request,
        action_code="user.create",
        result="success",
        actor=_actor(db, current),
        object_type="user",
        object_id=str(user.id),
        object_name=user.name,
        detail_summary=f"新建用户 {user.name}",
        after={
            "name": user.name,
            "account": user.account,
            "phone": mask_phone(user.phone),
            "department_id": user.department_id,
            "roles": [role.code for role in roles],
            "status": user.status,
            "password": "***",
        },
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            "账号或手机号已存在",
            code=40902,
            status_code=409,
            field_errors={"account": "账号或手机号已存在"},
        ) from None
    db.refresh(user)
    return _single_response(db, user)


def update_user(
    db: Session,
    request: Request,
    current: CurrentUser,
    user_id: int,
    payload: UserUpdate,
) -> UserResponse:
    extra = payload.model_extra or {}
    if "account" in extra:
        raise AppError(
            "登录账号不可修改",
            code=42201,
            status_code=422,
            field_errors={"account": "登录账号不可修改"},
        )
    user = _user_or_404(db, user_id)
    assert_user_in_scope(db, current, user)
    before: dict[str, object] = {}
    after: dict[str, object] = {}

    if payload.name is not None:
        name = payload.name.strip()
        if name != user.name:
            before["name"] = user.name
            after["name"] = name
            user.name = name
    if payload.phone is not None:
        phone = payload.phone.strip()
        if phone != user.phone:
            _assert_phone_available(db, phone, exclude_id=user.id)
            before["phone"] = mask_phone(user.phone)
            after["phone"] = mask_phone(phone)
            user.phone = phone
    if payload.department_id is not None and payload.department_id != user.department_id:
        if user.id == current.id:
            raise AppError(
                MSG_SELF_ROLE_OR_DEPT,
                code=42201,
                status_code=422,
                field_errors={"department_id": MSG_SELF_ROLE_OR_DEPT},
            )
        _resolve_department(db, payload.department_id)
        assert_department_in_scope(db, current, payload.department_id)
        before["department_id"] = user.department_id
        after["department_id"] = payload.department_id
        user.department_id = payload.department_id
        # 部门变化会改变数据范围，立即失效旧会话（§5.4）。
        _revoke_sessions(db, user.id)
    if payload.remark is not None:
        remark = payload.remark.strip() or None
        if remark != user.remark:
            before["remark"] = user.remark
            after["remark"] = remark
            user.remark = remark
    if payload.role_ids is not None:
        roles = _resolve_roles(db, current, payload.role_ids)
        previous = _roles_map(db, [user.id]).get(user.id, [])
        next_codes = [role.code for role in roles]
        previous_codes = [role.code for role in previous]
        # 只有角色真正变化才拦本人：前端整表 PATCH 会原样回传未修改的 role_ids。
        if sorted(previous_codes) != sorted(next_codes):
            if user.id == current.id:
                raise AppError(
                    MSG_SELF_ROLE_OR_DEPT,
                    code=42201,
                    status_code=422,
                    field_errors={"role_ids": MSG_SELF_ROLE_OR_DEPT},
                )
            if "admin" in previous_codes and "admin" not in next_codes:
                _assert_last_admin_survives(db, removed_user_id=user.id)
            db.execute(delete(UserRole).where(UserRole.user_id == user.id))
            db.add_all([UserRole(user_id=user.id, role_id=role.id) for role in roles])
            _revoke_sessions(db, user.id)
            before["roles"] = previous_codes
            after["roles"] = next_codes

    if after:
        record_audit(
            db,
            request,
            action_code="user.update",
            result="success",
            actor=_actor(db, current),
            object_type="user",
            object_id=str(user.id),
            object_name=user.name,
            detail_summary=f"编辑用户 {user.name}",
            before=before,
            after=after,
        )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            "手机号已被使用", code=40902, status_code=409, field_errors={"phone": "手机号已被使用"}
        ) from None
    db.refresh(user)
    return _single_response(db, user)


def update_user_roles(
    db: Session,
    request: Request,
    current: CurrentUser,
    user_id: int,
    role_ids: list[int],
) -> UserResponse:
    user = _user_or_404(db, user_id)
    if user.id == current.id:
        raise AppError(
            MSG_SELF_ROLE_OR_DEPT,
            code=42201,
            status_code=422,
            field_errors={"role_ids": MSG_SELF_ROLE_OR_DEPT},
        )
    roles = _resolve_roles(db, current, role_ids)
    previous = _roles_map(db, [user.id]).get(user.id, [])
    next_codes = [role.code for role in roles]
    if "admin" in [role.code for role in previous] and "admin" not in next_codes:
        # 先保留规格 40905：非管理员摘除最后一个管理员时返回“最后一个管理员”而不是 403。
        _assert_last_admin_survives(db, removed_user_id=user.id)
    assert_user_in_scope(db, current, user)

    db.execute(delete(UserRole).where(UserRole.user_id == user.id))
    db.add_all([UserRole(user_id=user.id, role_id=role.id) for role in roles])
    _revoke_sessions(db, user.id)
    record_audit(
        db,
        request,
        action_code="user.role.update",
        result="success",
        actor=_actor(db, current),
        object_type="user",
        object_id=str(user.id),
        object_name=user.name,
        detail_summary=f"调整用户角色 {user.name}",
        before={"roles": [role.code for role in previous]},
        after={"roles": next_codes},
    )
    db.commit()
    db.refresh(user)
    return _single_response(db, user)


def set_user_enabled(
    db: Session,
    request: Request,
    current: CurrentUser,
    user_id: int,
    *,
    enabled: bool,
) -> UserResponse:
    user = _user_or_404(db, user_id)
    if user.id == current.id:
        raise AppError(
            "不能停用自己的账号" if not enabled else "不能启用自己已停用的账号",
            code=42201,
            status_code=422,
        )
    if not enabled and "admin" in {
        role.code for role in _roles_map(db, [user.id]).get(user.id, [])
    }:
        # 同上：最后管理员守卫的错误码优先于数据范围 403。
        _assert_last_admin_survives(db, removed_user_id=user.id)
    assert_user_in_scope(db, current, user)
    previous_status = user.status
    unbound_openid: str | None = None
    if not enabled:
        user.status = "disabled"
        _revoke_sessions(db, user.id)
        unbound_openid = delete_binding_for_user(db, user.id)
    else:
        user.status = "active"

    record_audit(
        db,
        request,
        action_code="user.enable" if enabled else "user.disable",
        result="success",
        actor=_actor(db, current),
        object_type="user",
        object_id=str(user.id),
        object_name=user.name,
        detail_summary=("启用用户 " if enabled else "停用用户 ") + user.name,
        before={"status": previous_status},
        after={"status": user.status},
    )
    if unbound_openid is not None:
        record_audit(
            db,
            request,
            action_code="auth.wechat_unbind",
            result="success",
            actor=_actor(db, current),
            object_type="user",
            object_id=str(user.id),
            object_name=user.name,
            detail_summary="停用账号解除小程序微信",
            after={"openid_masked": mask_openid(unbound_openid)},
        )
    db.commit()
    db.refresh(user)
    return _single_response(db, user)


def reset_user_password(
    db: Session, request: Request, current: CurrentUser, user_id: int
) -> ResetPasswordResponse:
    limiter_key = f"reset_password:{_client_ip(request)}:{user_id}"
    if not reset_password_limiter.allow(
        limiter_key,
        settings.user_reset_password_rate_limit,
        settings.user_reset_password_rate_window_minutes * 60,
    ):
        raise AppError("操作过于频繁，请稍后重试", code=42901, status_code=429)

    user = _user_or_404(db, user_id)
    assert_user_in_scope(db, current, user)
    temporary_password = _generate_temporary_password()
    user.password_hash = hash_password(temporary_password)
    user.must_change_password = True
    user.locked_until = None
    _revoke_sessions(db, user.id)
    unbound_openid = delete_binding_for_user(db, user.id)
    record_audit(
        db,
        request,
        action_code="user.reset_password",
        result="success",
        actor=_actor(db, current),
        object_type="user",
        object_id=str(user.id),
        object_name=user.name,
        detail_summary=f"重置密码 {user.name}",
        after={"password": "***"},
    )
    if unbound_openid is not None:
        record_audit(
            db,
            request,
            action_code="auth.wechat_unbind",
            result="success",
            actor=_actor(db, current),
            object_type="user",
            object_id=str(user.id),
            object_name=user.name,
            detail_summary="重置密码解除小程序微信",
            after={"openid_masked": mask_openid(unbound_openid)},
        )
    db.commit()
    return ResetPasswordResponse(temporary_password=temporary_password)
