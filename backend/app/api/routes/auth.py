from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_password_changed
from app.core.config import settings
from app.core.db import get_db
from app.schemas.auth import (
    ChangePasswordRequest,
    ChangePasswordResponse,
    ChangePhoneRequest,
    ChangePhoneResponse,
    LoginRequest,
    LoginResponse,
    LogoutRequest,
    LogoutResponse,
    MeResponse,
    MiniappWechatBindingStatus,
    WechatBindRequest,
    WechatLoginRequest,
)
from app.services import auth as auth_service
from app.services import auth_wechat

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=LoginResponse, summary="登录")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
) -> LoginResponse:
    result = auth_service.authenticate(
        db,
        request,
        account=payload.account,
        password=payload.password,
        remember=payload.remember,
    )
    # 小程序用 Bearer：不写会话 Cookie，避免同域写请求触发 CSRF Origin 校验。
    if request.headers.get("x-client") == "miniapp":
        result.response.access_token = result.token
    else:
        response.set_cookie(
            key=settings.session_cookie_name,
            value=result.token,
            max_age=result.max_age,
            httponly=True,
            samesite="lax",
            secure=settings.cookie_secure,
            path="/",
        )
    return result.response


@router.post("/wechat/login", response_model=LoginResponse, summary="微信快捷登录")
def wechat_login(
    payload: WechatLoginRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
) -> LoginResponse:
    result = auth_wechat.wechat_login(db, request, code=payload.code)
    # 小程序只用 Bearer；不写 Cookie，避免把微信快捷登录带进浏览器会话。
    result.response.access_token = result.token
    return result.response


@router.get(
    "/wechat/binding",
    response_model=MiniappWechatBindingStatus,
    summary="小程序微信绑定状态",
)
def wechat_binding_status(
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
) -> MiniappWechatBindingStatus:
    return auth_wechat.binding_status(db, current.id)


@router.post("/wechat/binding", response_model=MiniappWechatBindingStatus, summary="绑定小程序微信")
def bind_wechat(
    payload: WechatBindRequest,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
) -> MiniappWechatBindingStatus:
    require_password_changed(current)
    return auth_wechat.bind_wechat(db, request, current, code=payload.code)


@router.delete(
    "/wechat/binding", response_model=MiniappWechatBindingStatus, summary="解除小程序微信绑定"
)
def unbind_wechat(
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
) -> MiniappWechatBindingStatus:
    require_password_changed(current)
    return auth_wechat.unbind_wechat(db, request, current)


@router.post("/change-password", response_model=ChangePasswordResponse, summary="修改密码")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
) -> ChangePasswordResponse:
    return auth_service.change_password(
        db,
        request,
        current,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )


@router.patch("/me/phone", response_model=ChangePhoneResponse, summary="修改本人手机号")
def change_phone(
    payload: ChangePhoneRequest,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
) -> ChangePhoneResponse:
    require_password_changed(current)
    return auth_service.change_phone(db, request, current, phone=payload.phone)


@router.post("/logout", response_model=LogoutResponse, summary="退出登录")
def logout(
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
    payload: LogoutRequest | None = None,
) -> LogoutResponse:
    auth_service.logout(
        db,
        request,
        unbind_wechat=payload.unbind_wechat if payload is not None else False,
    )
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )
    return LogoutResponse(ok=True)


@router.get("/me", response_model=MeResponse, summary="当前登录用户")
def me(current: CurrentUserDep) -> MeResponse:
    return auth_service.build_me(current)
