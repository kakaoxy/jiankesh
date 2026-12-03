from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.auth import DepartmentRef, RoleRef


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


class UserUpdate(BaseModel):
    """不含 account/initial_password/role_ids/enabled；多传 account 由 Service 拒绝。"""

    model_config = ConfigDict(extra="allow")

    name: str | None = Field(default=None, min_length=2, max_length=20)
    phone: str | None = None
    department_id: int | None = None
    remark: str | None = Field(default=None, max_length=200)


class UserRolesUpdate(BaseModel):
    role_ids: list[int] = Field(min_length=1)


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
