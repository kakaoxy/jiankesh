"""角色与权限契约（阶段 4 §5.1）。"""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.permissions import DataScope
from app.schemas.auth import DepartmentRef


class PermissionDefinition(BaseModel):
    key: str
    label: str
    action: str
    action_label: str
    applicable: bool


class PermissionResource(BaseModel):
    resource: str
    name: str
    group_key: str
    group_name: str
    permissions: list[PermissionDefinition]


class PermissionGroup(BaseModel):
    key: str
    name: str
    resources: list[PermissionResource]


class PermissionCatalog(BaseModel):
    """50 项权限字典：矩阵渲染以此为准，前端不硬编码（§4.1）。"""

    total: int
    applicable_total: int
    groups: list[PermissionGroup]


class RoleSummary(BaseModel):
    id: int
    code: str
    name: str
    description: str | None
    is_builtin: bool
    data_scope: DataScope
    member_count: int
    updated_at: datetime
    updated_by: int | None
    updated_by_name: str | None = None


class RoleListResponse(BaseModel):
    items: list[RoleSummary]
    role_count: int
    # 全系统拥有任一角色的去重用户数，不是 member_count 求和（§5.1）。
    member_total: int


class RolePermissionState(BaseModel):
    key: str
    granted: bool
    applicable: bool


class RoleDetail(RoleSummary):
    permissions: list[RolePermissionState]
    granted_count: int


def _strip_name(value: object) -> object:
    """先 trim 再校验长度：避免 "   " 通过 min_length 后落库成空角色名。"""
    return value.strip() if isinstance(value, str) else value


class RoleCreate(BaseModel):
    name: str = Field(min_length=2, max_length=20)
    code: str = Field(pattern=r"^[a-z0-9_]{3,32}$")
    description: str | None = Field(default=None, max_length=100)
    data_scope: DataScope = DataScope.SELF
    copy_from_role_id: int | None = None

    _validate_name = field_validator("name", mode="before")(_strip_name)


class RoleUpdate(BaseModel):
    """仅名称/描述；code 与 data_scope 走权限接口（§3.9）。"""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=20)
    description: str | None = Field(default=None, max_length=100)

    _validate_name = field_validator("name", mode="before")(_strip_name)


class PermissionUpdate(BaseModel):
    granted_keys: list[str] = Field(default_factory=list)
    data_scope: DataScope


class RoleMember(BaseModel):
    id: int
    name: str
    account: str
    phone_masked: str
    department: DepartmentRef
    status: str
    last_login_at: datetime | None
    roles: list[str] = Field(default_factory=list)


class RoleMemberList(BaseModel):
    items: list[RoleMember]
    total: int
    page: int
    page_size: int


class RemoveMemberResponse(BaseModel):
    ok: bool = True
    member_count: int
