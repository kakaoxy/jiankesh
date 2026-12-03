from enum import StrEnum

# 本模块只定义与页面直接相关的 12 个系统权限；业务模块权限由后续模块补全。
SYSTEM_PERMISSIONS: dict[str, str] = {
    "system.user.view": "查看用户",
    "system.user.create": "新建用户",
    "system.user.update": "编辑用户",
    "system.user.disable": "停用/启用用户",
    "system.user.reset_password": "重置密码",
    "system.user.export": "导出名单",
    "system.role.view": "查看角色",
    "system.role.create": "新建角色",
    "system.role.update": "编辑角色",
    "system.role.delete": "删除角色",
    "system.audit.view": "查看操作日志",
    "system.audit.export": "导出日志",
}

ALL_SYSTEM_PERMISSION_KEYS: tuple[str, ...] = tuple(SYSTEM_PERMISSIONS)


class DataScope(StrEnum):
    ALL = "all"
    ALL_ORDERS = "all_orders"
    FINANCE = "finance"
    DEPARTMENT = "department"
    SELF_STORE = "self_store"
    SELF = "self"


DATA_SCOPE_LABELS: dict[str, str] = {
    DataScope.ALL: "全部数据",
    DataScope.ALL_ORDERS: "全部订单",
    DataScope.FINANCE: "财务数据 + 必要订单",
    DataScope.DEPARTMENT: "本部门及下属",
    DataScope.SELF_STORE: "本人及本人维护门店",
    DataScope.SELF: "仅本人",
}

DATA_SCOPE_ORDER: tuple[str, ...] = (
    DataScope.ALL,
    DataScope.ALL_ORDERS,
    DataScope.FINANCE,
    DataScope.DEPARTMENT,
    DataScope.SELF_STORE,
    DataScope.SELF,
)


def ordered_scopes(scopes: set[str]) -> list[str]:
    """按展示顺序输出数据范围，未知值兜底放末尾。"""
    known = [scope for scope in DATA_SCOPE_ORDER if scope in scopes]
    unknown = sorted(scopes.difference(known))
    return known + unknown
