import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic_core import PydanticCustomError

from app.schemas.auth import DepartmentRef, RoleRef

# 与前端 lib/validation/user.ts 及规格 §4.4 文案保持一致。
NAME_RULE_MESSAGE = "请输入 2–20 位姓名"
PHONE_RULE_MESSAGE = "请输入有效的 11 位手机号"
ROLE_RULE_MESSAGE = "请至少选择一个角色"
PHONE_PATTERN = re.compile(r"^1[3-9]\d{9}$")
NAME_PATTERN = re.compile(r"^[\u4e00-\u9fa5a-zA-Z·\s]+$")


def _check_name(value: object) -> object:
    """先 trim 再校验长度：避免 "   " 通过 min_length 后落库成空姓名。"""
    if not isinstance(value, str):
        return value
    trimmed = value.strip()
    if not 2 <= len(trimmed) <= 20 or not NAME_PATTERN.match(trimmed):
        raise PydanticCustomError("name_invalid", NAME_RULE_MESSAGE)
    return trimmed


def _check_phone(value: object, *, blank_as_none: bool) -> object:
    """先 trim 再校验 11 位手机号；编辑时留空视为不修改（§4.6）。"""
    if not isinstance(value, str):
        return value
    trimmed = value.strip()
    if blank_as_none and not trimmed:
        return None
    if not PHONE_PATTERN.match(trimmed):
        raise PydanticCustomError("phone_invalid", PHONE_RULE_MESSAGE)
    return trimmed


def _check_role_ids(value: object) -> object:
    if isinstance(value, list) and not value:
        raise PydanticCustomError("roles_required", ROLE_RULE_MESSAGE)
    return value


class UserResponse(BaseModel):
    """用户列表/详情统一响应；手机号只返回脱敏值。"""

    id: int
    name: str
    account: str
    phone_masked: str
    department: DepartmentRef
    roles: list[RoleRef]
    effective_scopes: list[str]
    status: str
    last_login_at: datetime | None
    remark: str | None
    created_at: datetime
    updated_at: datetime


class UserStats(BaseModel):
    total_users: int
    active_users: int
    disabled_users: int
    pending_users: int


class PaginatedUsers(BaseModel):
    items: list[UserResponse]
    total: int
    page: int
    page_size: int


class UserFilter(BaseModel):
    """列表查询与导出共用的筛选条件（阶段 3 §5.3）。"""

    q: str | None = Field(default=None, max_length=64)
    role: str | None = Field(default=None, max_length=32)
    status: str | None = Field(default=None, max_length=16)
    department: int | None = None
    page: int = Field(default=1, ge=1)
    # 上限在 Service 内按 100 截断（§5.3「超出最大值按 100」），不在此报 422。
    page_size: int = Field(default=9, ge=1)


class UserCreate(BaseModel):
    name: str = Field(min_length=2, max_length=20)
    phone: str = Field(pattern=r"^1[3-9]\d{9}$")
    account: str = Field(pattern=r"^[a-z][a-z0-9._-]{3,31}$")
    initial_password: str = Field(min_length=8, max_length=32)
    department_id: int
    role_ids: list[int] = Field(min_length=1)
    remark: str | None = Field(default=None, max_length=200)
    # 关闭「创建后立即启用」时落 pending（待激活）；产品不提供创建为停用（§5.4）。
    enabled: bool = True

    _validate_name = field_validator("name", mode="before")(_check_name)
    _validate_phone = field_validator("phone", mode="before")(
        lambda value: _check_phone(value, blank_as_none=False)
    )
    _validate_role_ids = field_validator("role_ids", mode="before")(_check_role_ids)


class UserUpdate(BaseModel):
    """不含 account/initial_password/enabled。

    role_ids 为空表示不改角色；多传 account 由 Service 拒绝。
    """

    model_config = ConfigDict(extra="allow")

    name: str | None = Field(default=None, min_length=2, max_length=20)
    phone: str | None = None
    department_id: int | None = None
    role_ids: list[int] | None = Field(default=None, min_length=1)
    remark: str | None = Field(default=None, max_length=200)

    # 编辑时手机号留空表示不修改（§4.6），非空则按 11 位校验。
    _validate_name = field_validator("name", mode="before")(_check_name)
    _validate_phone = field_validator("phone", mode="before")(
        lambda value: _check_phone(value, blank_as_none=True)
    )
    _validate_role_ids = field_validator("role_ids", mode="before")(_check_role_ids)


class UserRolesUpdate(BaseModel):
    role_ids: list[int] = Field(min_length=1)

    _validate_role_ids = field_validator("role_ids", mode="before")(_check_role_ids)


class ResetPasswordResponse(BaseModel):
    temporary_password: str


class DepartmentItem(BaseModel):
    id: int
    name: str


class AssignableRole(BaseModel):
    id: int
    code: str
    name: str
    description: str | None
    data_scope: str
