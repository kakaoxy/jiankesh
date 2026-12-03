"""角色与权限服务：读写拆分，Router 只依赖本模块。"""

from app.services.roles.commands import (
    create_role,
    delete_role,
    remove_member,
    update_permissions,
    update_role,
)
from app.services.roles.queries import (
    get_role,
    list_role_members,
    list_roles,
    permission_catalog,
)

__all__ = [
    "create_role",
    "delete_role",
    "get_role",
    "list_role_members",
    "list_roles",
    "permission_catalog",
    "remove_member",
    "update_permissions",
    "update_role",
]
