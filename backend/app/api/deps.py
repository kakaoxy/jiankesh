from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.errors import AppError
from app.services.auth import CurrentUser, get_current_user


def current_user(
    request: Request,
    db: Annotated[Session, Depends(get_db)],
) -> CurrentUser:
    return get_current_user(db, request)


CurrentUserDep = Annotated[CurrentUser, Depends(current_user)]


def require_password_changed(user: CurrentUser) -> CurrentUser:
    """强制改密拦截：must_change_password=true 时仅允许 auth/me、改密、退出、health。"""
    if user.must_change_password:
        raise AppError("请先修改初始密码", code=40303, status_code=403)
    return user


def require_password_settled() -> Callable[[CurrentUser], CurrentUser]:
    """仅拦截未改初始密码的会话，不要求具体权限码（登录后的选项类接口用）。"""

    def dependency(user: CurrentUserDep) -> CurrentUser:
        return require_password_changed(user)

    return dependency


def ensure_permission(user: CurrentUser, *permission_keys: str) -> CurrentUser:
    """在路由体内做权限校验（同一路径按参数返回不同视图时使用）。"""
    require_password_changed(user)
    if not set(permission_keys).intersection(user.permissions):
        raise AppError("无访问权限", code=40301, status_code=403)
    return user


def require_permission(*permission_keys: str) -> Callable[[CurrentUser], CurrentUser]:
    """任一权限命中即可。"""

    def dependency(user: CurrentUserDep) -> CurrentUser:
        require_password_changed(user)
        if not set(permission_keys).intersection(user.permissions):
            raise AppError("无访问权限", code=40301, status_code=403)
        return user

    return dependency


def require_all_permissions(*permission_keys: str) -> Callable[[CurrentUser], CurrentUser]:
    """必须同时具备全部权限。"""

    def dependency(user: CurrentUserDep) -> CurrentUser:
        require_password_changed(user)
        if not set(permission_keys).issubset(user.permissions):
            raise AppError("无访问权限", code=40301, status_code=403)
        return user

    return dependency


def require_data_scope(permission_key: str, scope: str) -> Callable[[CurrentUser], CurrentUser]:
    """权限 + 有效数据范围双重校验。"""

    def dependency(user: CurrentUserDep) -> CurrentUser:
        require_password_changed(user)
        if permission_key not in user.permissions:
            raise AppError("无访问权限", code=40301, status_code=403)
        if scope not in user.effective_scopes:
            raise AppError("无数据权限", code=40302, status_code=403)
        return user

    return dependency
