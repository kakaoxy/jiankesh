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
}
