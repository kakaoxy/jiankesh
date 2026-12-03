from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class AuditActionMeta:
    label: str
    sensitive: bool
    module: str


# 审计动作字典唯一来源；阶段 5 的筛选/展示复用同一份文案。
AUDIT_ACTIONS: dict[str, AuditActionMeta] = {
    "auth.login": AuditActionMeta(label="登录", sensitive=False, module="系统管理"),
    "auth.login_failed": AuditActionMeta(label="登录失败", sensitive=False, module="系统管理"),
    "auth.change_password": AuditActionMeta(label="修改密码", sensitive=True, module="系统管理"),
    "user.create": AuditActionMeta(label="新建用户", sensitive=False, module="系统管理"),
    "user.update": AuditActionMeta(label="编辑用户", sensitive=False, module="系统管理"),
    "user.role.update": AuditActionMeta(label="调整用户角色", sensitive=True, module="系统管理"),
    "user.disable": AuditActionMeta(label="停用用户", sensitive=False, module="系统管理"),
    "user.enable": AuditActionMeta(label="启用用户", sensitive=False, module="系统管理"),
    "user.reset_password": AuditActionMeta(label="重置密码", sensitive=True, module="系统管理"),
    "user.export": AuditActionMeta(label="导出用户名单", sensitive=True, module="系统管理"),
    "role.create": AuditActionMeta(label="创建角色", sensitive=False, module="角色权限"),
    "role.update": AuditActionMeta(label="编辑角色", sensitive=False, module="角色权限"),
    "role.permission.update": AuditActionMeta(label="修改权限", sensitive=True, module="角色权限"),
    "role.delete": AuditActionMeta(label="删除角色", sensitive=True, module="角色权限"),
    "role.member.remove": AuditActionMeta(label="移除成员", sensitive=True, module="角色权限"),
}
