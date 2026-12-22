"""业务权限字典（阶段 4 §4.1 与附录 A）：唯一来源，矩阵渲染与种子均以此为准。

权限键格式 `模块.资源.动作`：11 个资源 × 5 个动作 = 55 个定义；其中 13 个不可授予
（财务订单的新增/编辑/删除/导出 + 绩效佣金整行 + 销售人分配的四个非编辑动作），可授予 42 个。
`system.*` 12 项系统权限不在此表内，见 `app.core.permissions`。
"""

from dataclasses import dataclass

ALL_ACTIONS: tuple[str, ...] = ("view", "create", "update", "delete", "export")

ACTION_LABELS: dict[str, str] = {
    "view": "查看",
    "create": "新增",
    "update": "编辑",
    "delete": "删除",
    "export": "导出",
}


@dataclass(frozen=True, slots=True)
class BusinessResource:
    """一个功能行：资源键、展示名、所属分组与可授予动作。"""

    resource: str
    name: str
    group_key: str
    group_name: str
    applicable: tuple[str, ...] = ALL_ACTIONS

    def key(self, action: str) -> str:
        return f"{self.resource}.{action}"


GROUPS: tuple[tuple[str, str], ...] = (
    ("order", "订单管理"),
    ("bank", "银行与政策"),
    ("merchant", "商户与经纪人"),
    ("finance", "财务与绩效"),
)

RESOURCES: tuple[BusinessResource, ...] = (
    BusinessResource("order.appointment", "预约单与报单", "order", "订单管理"),
    BusinessResource("order.dispatch", "派单配单", "order", "订单管理"),
    BusinessResource("order.case", "按揭订单与案件进度", "order", "订单管理"),
    # 销售人分配只开放编辑；查看随订单读取权限，不另设授予项。
    BusinessResource("order.sales_allocation", "销售人分配", "order", "订单管理", ("update",)),
    BusinessResource("bank.branch", "合作银行与支行", "bank", "银行与政策"),
    BusinessResource("bank.loan_officer", "信贷员", "bank", "银行与政策"),
    BusinessResource("bank.policy", "银行合作政策", "bank", "银行与政策"),
    BusinessResource("merchant.store", "商户门店", "merchant", "商户与经纪人"),
    BusinessResource("merchant.agent", "门店经纪人", "merchant", "商户与经纪人"),
    # 财务订单只读：新增/编辑/删除/导出 4 个单元格不可授予。
    BusinessResource("finance.order", "财务订单", "finance", "财务与绩效", ("view",)),
    # 绩效佣金整行不可授予（5 项）。
    BusinessResource("performance.commission", "绩效佣金", "finance", "财务与绩效", ()),
)

ALL_BUSINESS_KEYS: tuple[str, ...] = tuple(
    f"{resource.resource}.{action}" for resource in RESOURCES for action in ALL_ACTIONS
)

APPLICABLE_KEYS: tuple[str, ...] = tuple(
    f"{resource.resource}.{action}"
    for resource in RESOURCES
    for action in ALL_ACTIONS
    if action in resource.applicable
)

_BUSINESS_KEY_SET = frozenset(ALL_BUSINESS_KEYS)
_APPLICABLE_KEY_SET = frozenset(APPLICABLE_KEYS)
_RESOURCE_BY_KEY = {resource.resource: resource for resource in RESOURCES}


def is_business_key(key: str) -> bool:
    return key in _BUSINESS_KEY_SET


def is_applicable(key: str) -> bool:
    return key in _APPLICABLE_KEY_SET


def resource_of(key: str) -> BusinessResource | None:
    """按 `模块.资源` 前缀取资源定义，未知返回 None。"""
    prefix = key.rsplit(".", 1)[0] if key.count(".") >= 2 else ""
    return _RESOURCE_BY_KEY.get(prefix)


def permission_label(key: str) -> str:
    """`order.case.update` → `按揭订单与案件进度 编辑`，用于审计摘要。"""
    resource = resource_of(key)
    action = key.rsplit(".", 1)[-1]
    if resource is None:
        return key
    return f"{resource.name} {ACTION_LABELS.get(action, action)}"


# 「跟单权限」的唯一定义：命中任一键即为跟单人。派单候选人（配单/接待人）与
# 报单微信提醒收件人共用这一口径，禁止各处另写一组条件（C3）。
FOLLOW_UP_PERMISSION_KEYS: tuple[str, ...] = ("order.dispatch.view", "order.case.update")


# 「合同工具」的唯一定义（063）：按角色而非权限键授权——管理员始终可用，其余员工必须持有
# 内置「签约员」角色。不写成权限键的原因：管理员在矩阵中恒等于全部可授予项，且任何角色都能
# 被授予任一可授予键，二者都会绕过「只有签约员角色可用」的口径。
CONTRACT_SIGNER_ROLE_CODE = "contract_signer"


# 内置角色默认权限（§4.2）。admin 为全部可授予项，不写入不可授予的 9 个键。
# 049 §3/§9：财务订单仅 finance 与管理员可用；operations 不默认含 finance.order.view
# （既有库的 built-in operations 授权由 20261216_0027 回收）。
OPERATIONS_DEFAULTS: tuple[str, ...] = (
    "order.appointment.view",
    "order.appointment.create",
    "order.appointment.update",
    "order.appointment.export",
    "order.dispatch.view",
    "order.dispatch.create",
    "order.dispatch.update",
    "order.dispatch.export",
    "order.case.view",
    "order.case.update",
    "order.case.export",
    "bank.branch.view",
    "bank.branch.create",
    "bank.branch.update",
    "bank.loan_officer.view",
    "bank.loan_officer.create",
    "bank.loan_officer.update",
    "bank.policy.view",
    "bank.policy.create",
    "bank.policy.update",
    "bank.policy.export",
    "merchant.store.view",
    "merchant.store.export",
    "merchant.agent.view",
    "merchant.agent.export",
)

FINANCE_DEFAULTS: tuple[str, ...] = (
    "finance.order.view",
    "order.sales_allocation.update",
    "order.appointment.view",
    "order.case.view",
    "merchant.store.view",
    "merchant.store.export",
    "merchant.agent.view",
    "merchant.agent.export",
)

SALES_DEFAULTS: tuple[str, ...] = (
    "order.appointment.view",
    "order.appointment.create",
    "order.appointment.update",
    "order.case.view",
    "merchant.store.view",
    "merchant.store.create",
    "merchant.store.update",
    "merchant.store.delete",
    "merchant.store.export",
    "merchant.agent.view",
    "merchant.agent.create",
    "merchant.agent.update",
    "merchant.agent.delete",
    "merchant.agent.export",
)

DEFAULT_ROLE_PERMISSIONS: dict[str, tuple[str, ...]] = {
    "admin": APPLICABLE_KEYS,
    "operations": OPERATIONS_DEFAULTS,
    "finance": FINANCE_DEFAULTS,
    "sales": SALES_DEFAULTS,
}
