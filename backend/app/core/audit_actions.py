from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class AuditActionMeta:
    label: str
    sensitive: bool
    module: str


# 审计动作字典唯一来源（规格 05-操作日志 §4.2）；筛选/列表/详情/导出复用同一份文案。
AUDIT_ACTIONS: dict[str, AuditActionMeta] = {
    "auth.login": AuditActionMeta(label="登录", sensitive=False, module="系统管理"),
    "auth.login_failed": AuditActionMeta(label="登录失败", sensitive=False, module="系统管理"),
    "auth.wechat_login": AuditActionMeta(label="微信快捷登录", sensitive=False, module="系统管理"),
    "auth.wechat_bind": AuditActionMeta(label="绑定小程序微信", sensitive=True, module="系统管理"),
    "auth.wechat_unbind": AuditActionMeta(
        label="解除小程序微信", sensitive=True, module="系统管理"
    ),
    "auth.change_password": AuditActionMeta(label="修改密码", sensitive=True, module="系统管理"),
    "auth.change_phone": AuditActionMeta(label="修改手机号", sensitive=True, module="系统管理"),
    "user.create": AuditActionMeta(label="创建用户", sensitive=False, module="用户管理"),
    "user.update": AuditActionMeta(label="编辑用户", sensitive=False, module="用户管理"),
    "user.role.update": AuditActionMeta(label="修改用户角色", sensitive=True, module="用户管理"),
    "user.disable": AuditActionMeta(label="停用账号", sensitive=True, module="用户管理"),
    "user.enable": AuditActionMeta(label="启用账号", sensitive=True, module="用户管理"),
    "user.reset_password": AuditActionMeta(label="重置密码", sensitive=True, module="用户管理"),
    "user.export": AuditActionMeta(label="导出用户名单", sensitive=False, module="用户管理"),
    "role.create": AuditActionMeta(label="创建角色", sensitive=False, module="角色权限"),
    "role.update": AuditActionMeta(label="编辑角色", sensitive=False, module="角色权限"),
    "role.permission.update": AuditActionMeta(label="修改权限", sensitive=True, module="角色权限"),
    "role.delete": AuditActionMeta(label="删除角色", sensitive=True, module="角色权限"),
    "role.member.remove": AuditActionMeta(label="移除成员", sensitive=True, module="角色权限"),
    "audit.export": AuditActionMeta(label="导出日志", sensitive=False, module="系统管理"),
    "wechat.oa.bind": AuditActionMeta(label="绑定服务号微信", sensitive=True, module="系统管理"),
    "order.progress.update": AuditActionMeta(label="更新进度", sensitive=False, module="按揭订单"),
    "order.create": AuditActionMeta(label="创建预约单", sensitive=False, module="按揭订单"),
    "order.dispatch": AuditActionMeta(label="派单", sensitive=False, module="按揭订单"),
    "order.sign_confirm": AuditActionMeta(label="签单确认", sensitive=True, module="按揭订单"),
    "order.approval": AuditActionMeta(label="登记审批", sensitive=False, module="按揭订单"),
    "order.business_confirm": AuditActionMeta(
        label="销售业务确认", sensitive=False, module="按揭订单"
    ),
    "order.disbursement": AuditActionMeta(label="放款登记", sensitive=False, module="按揭订单"),
    "order.cancel": AuditActionMeta(label="取消订单", sensitive=False, module="按揭订单"),
    "order.complete": AuditActionMeta(label="完结订单", sensitive=False, module="按揭订单"),
    "order.reassign.request": AuditActionMeta(label="提请改派", sensitive=True, module="按揭订单"),
    "order.reassign.review": AuditActionMeta(label="审批改派", sensitive=True, module="按揭订单"),
    "order.attachment.upload": AuditActionMeta(
        label="上传附件", sensitive=False, module="按揭订单"
    ),
    "order.attachment.delete": AuditActionMeta(
        label="删除附件", sensitive=False, module="按揭订单"
    ),
    "order.transfer_maintenance.update": AuditActionMeta(
        label="维护过户资料", sensitive=False, module="按揭订单"
    ),
    "order.merchant_ledger.update": AuditActionMeta(
        label="修改商户账本", sensitive=False, module="按揭订单"
    ),
    "order.merchant_ledger.payment.create": AuditActionMeta(
        label="添加商户账本支付", sensitive=False, module="按揭订单"
    ),
    "order.personal_settlement.create": AuditActionMeta(
        label="销售个人结算", sensitive=False, module="按揭订单"
    ),
    "order.sales_fields.update": AuditActionMeta(
        label="修改买房与客户信息", sensitive=False, module="按揭订单"
    ),
    "order.sales_allocation.update": AuditActionMeta(
        label="维护销售人分配", sensitive=False, module="按揭订单"
    ),
    "finance.payment.import": AuditActionMeta(label="导入回款", sensitive=False, module="财务订单"),
    "finance.statement.export": AuditActionMeta(
        label="导出对账单", sensitive=False, module="财务订单"
    ),
    "finance.order.export": AuditActionMeta(
        label="导出财务订单", sensitive=False, module="财务订单"
    ),
    "finance.receipt.create": AuditActionMeta(
        label="登记银行回款", sensitive=False, module="财务订单"
    ),
    "finance.payment.create": AuditActionMeta(
        label="登记员工付款", sensitive=False, module="财务订单"
    ),
    "finance.advance_subsidy.update": AuditActionMeta(
        label="变更垫付补贴", sensitive=False, module="财务订单"
    ),
    "workbench.group.create": AuditActionMeta(
        label="创建报单人分组", sensitive=False, module="财务订单"
    ),
    "workbench.group.update": AuditActionMeta(
        label="编辑报单人分组", sensitive=False, module="财务订单"
    ),
    "workbench.group.delete": AuditActionMeta(
        label="删除报单人分组", sensitive=False, module="财务订单"
    ),
    "finance.reminder.settings.update": AuditActionMeta(
        label="保存到期提醒规则", sensitive=False, module="财务订单"
    ),
    "performance.rule.save": AuditActionMeta(
        label="保存绩效核算规则", sensitive=False, module="财务订单"
    ),
    "performance.manager.save": AuditActionMeta(
        label="设置绩效管理人", sensitive=False, module="财务订单"
    ),
    "performance.settlement.confirm": AuditActionMeta(
        label="确认绩效汇总结算", sensitive=False, module="财务订单"
    ),
    "performance.adjustment.create": AuditActionMeta(
        label="生成绩效回调", sensitive=False, module="财务订单"
    ),
    "appointment.submit": AuditActionMeta(label="提交报单", sensitive=False, module="报单预约"),
    "bank.policy.update": AuditActionMeta(label="修改政策", sensitive=False, module="基础数据"),
    "bank.branch.create": AuditActionMeta(label="新增银行机构", sensitive=False, module="基础数据"),
    "bank.branch.update": AuditActionMeta(label="编辑银行机构", sensitive=False, module="基础数据"),
    "bank.loan_officer.create": AuditActionMeta(
        label="新增信贷员", sensitive=False, module="基础数据"
    ),
    "bank.loan_officer.update": AuditActionMeta(
        label="编辑信贷员", sensitive=False, module="基础数据"
    ),
    "merchant.store.create": AuditActionMeta(label="新增门店", sensitive=False, module="基础数据"),
    "merchant.store.update": AuditActionMeta(label="编辑门店", sensitive=False, module="基础数据"),
    "merchant.store.delete": AuditActionMeta(label="删除门店", sensitive=True, module="基础数据"),
    "merchant.agent.create": AuditActionMeta(
        label="新增经纪人", sensitive=False, module="基础数据"
    ),
    "merchant.agent.update": AuditActionMeta(
        label="编辑经纪人", sensitive=False, module="基础数据"
    ),
    "merchant.agent.delete": AuditActionMeta(label="删除经纪人", sensitive=True, module="基础数据"),
}

# 模块枚举顺序即筛选下拉顺序（规格 §4.3）。
AUDIT_MODULES: tuple[str, ...] = (
    "用户管理",
    "角色权限",
    "按揭订单",
    "财务订单",
    "系统管理",
    "报单预约",
    "基础数据",
)

# 筛选下拉选项：按模块顺序，再按字典插入顺序；前端不得硬编码动作文案。
AUDIT_ACTION_OPTIONS: list[dict[str, object]] = [
    {
        "code": code,
        "label": AUDIT_ACTIONS[code].label,
        "sensitive": AUDIT_ACTIONS[code].sensitive,
        "module": AUDIT_ACTIONS[code].module,
    }
    for module in AUDIT_MODULES
    for code in AUDIT_ACTIONS
    if AUDIT_ACTIONS[code].module == module
]
