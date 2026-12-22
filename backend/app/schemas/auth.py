import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic_core import PydanticCustomError

PHONE_RULE_MESSAGE = "请输入有效的 11 位手机号"
_PHONE_PATTERN = re.compile(r"^1[3-9]\d{9}$")


class LoginRequest(BaseModel):
    account: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)
    remember: bool = False


class DepartmentRef(BaseModel):
    id: int
    name: str


class RoleRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    data_scope: str


class LoginUser(BaseModel):
    id: int
    name: str
    account: str
    phone_masked: str
    department: DepartmentRef
    roles: list[RoleRef]
    effective_scopes: list[str]
    permissions: list[str]


class LoginResponse(BaseModel):
    user: LoginUser
    expires_at: datetime
    must_change_password: bool
    # 小程序通过 X-Client: miniapp 登录时返回 Bearer token；Web 继续依赖 HttpOnly Cookie。
    access_token: str | None = None


class WechatLoginRequest(BaseModel):
    code: str = Field(min_length=1, max_length=128)


class WechatBindRequest(BaseModel):
    code: str = Field(min_length=1, max_length=128)


class MiniappWechatBindingStatus(BaseModel):
    bound: bool
    bound_at: datetime | None = None
    available: bool


class LogoutRequest(BaseModel):
    unbind_wechat: bool = False


class MeResponse(BaseModel):
    user: LoginUser
    must_change_password: bool
    last_login_at: datetime | None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=128)


class ChangePasswordResponse(BaseModel):
    ok: bool
    must_change_password: bool


class ChangePhoneRequest(BaseModel):
    phone: str = Field(min_length=1, max_length=20)

    @field_validator("phone")
    @classmethod
    def _check_phone(cls, value: str) -> str:
        trimmed = value.strip()
        if not _PHONE_PATTERN.fullmatch(trimmed):
            raise PydanticCustomError("phone_invalid", PHONE_RULE_MESSAGE)
        return trimmed


class ChangePhoneResponse(BaseModel):
    ok: bool


class LogoutResponse(BaseModel):
    ok: bool
