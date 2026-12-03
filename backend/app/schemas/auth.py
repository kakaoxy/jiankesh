from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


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


class LogoutResponse(BaseModel):
    ok: bool
