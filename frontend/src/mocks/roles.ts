import type {
  PermissionCatalog,
  RoleDetail,
  RoleListResponse,
  RoleMemberList,
  RoleSummary,
} from "@/lib/api/roles";

/**
 * 演示数据（仅 `?demo=1` 且非生产构建时使用）：与画板 `Roles.dc.html` 一致。
 * 权限字典与后端 `app/core/business_permissions.py` 同源，此处为静态快照。
 */
export const MOCK_PERMISSION_CATALOG: PermissionCatalog = {
  "total": 50,
  "applicable_total": 41,
  "groups": [
    {
      "key": "order",
      "name": "订单管理",
      "resources": [
        {
          "resource": "order.appointment",
          "name": "预约单与报单",
          "group_key": "order",
          "group_name": "订单管理",
          "permissions": [
            {
              "key": "order.appointment.view",
              "label": "预约单与报单 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "order.appointment.create",
              "label": "预约单与报单 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": true
            },
            {
              "key": "order.appointment.update",
              "label": "预约单与报单 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": true
            },
            {
              "key": "order.appointment.delete",
              "label": "预约单与报单 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": true
            },
            {
              "key": "order.appointment.export",
              "label": "预约单与报单 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": true
            }
          ]
        },
        {
          "resource": "order.dispatch",
          "name": "派单配单",
          "group_key": "order",
          "group_name": "订单管理",
          "permissions": [
            {
              "key": "order.dispatch.view",
              "label": "派单配单 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "order.dispatch.create",
              "label": "派单配单 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": true
            },
            {
              "key": "order.dispatch.update",
              "label": "派单配单 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": true
            },
            {
              "key": "order.dispatch.delete",
              "label": "派单配单 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": true
            },
            {
              "key": "order.dispatch.export",
              "label": "派单配单 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": true
            }
          ]
        },
        {
          "resource": "order.case",
          "name": "按揭订单与案件进度",
          "group_key": "order",
          "group_name": "订单管理",
          "permissions": [
            {
              "key": "order.case.view",
              "label": "按揭订单与案件进度 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "order.case.create",
              "label": "按揭订单与案件进度 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": true
            },
            {
              "key": "order.case.update",
              "label": "按揭订单与案件进度 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": true
            },
            {
              "key": "order.case.delete",
              "label": "按揭订单与案件进度 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": true
            },
            {
              "key": "order.case.export",
              "label": "按揭订单与案件进度 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": true
            }
          ]
        }
      ]
    },
    {
      "key": "bank",
      "name": "银行与政策",
      "resources": [
        {
          "resource": "bank.branch",
          "name": "合作银行与支行",
          "group_key": "bank",
          "group_name": "银行与政策",
          "permissions": [
            {
              "key": "bank.branch.view",
              "label": "合作银行与支行 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "bank.branch.create",
              "label": "合作银行与支行 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": true
            },
            {
              "key": "bank.branch.update",
              "label": "合作银行与支行 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": true
            },
            {
              "key": "bank.branch.delete",
              "label": "合作银行与支行 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": true
            },
            {
              "key": "bank.branch.export",
              "label": "合作银行与支行 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": true
            }
          ]
        },
        {
          "resource": "bank.loan_officer",
          "name": "信贷员",
          "group_key": "bank",
          "group_name": "银行与政策",
          "permissions": [
            {
              "key": "bank.loan_officer.view",
              "label": "信贷员 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "bank.loan_officer.create",
              "label": "信贷员 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": true
            },
            {
              "key": "bank.loan_officer.update",
              "label": "信贷员 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": true
            },
            {
              "key": "bank.loan_officer.delete",
              "label": "信贷员 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": true
            },
            {
              "key": "bank.loan_officer.export",
              "label": "信贷员 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": true
            }
          ]
        },
        {
          "resource": "bank.policy",
          "name": "银行合作政策",
          "group_key": "bank",
          "group_name": "银行与政策",
          "permissions": [
            {
              "key": "bank.policy.view",
              "label": "银行合作政策 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "bank.policy.create",
              "label": "银行合作政策 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": true
            },
            {
              "key": "bank.policy.update",
              "label": "银行合作政策 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": true
            },
            {
              "key": "bank.policy.delete",
              "label": "银行合作政策 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": true
            },
            {
              "key": "bank.policy.export",
              "label": "银行合作政策 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": true
            }
          ]
        }
      ]
    },
    {
      "key": "merchant",
      "name": "商户与经纪人",
      "resources": [
        {
          "resource": "merchant.store",
          "name": "商户门店",
          "group_key": "merchant",
          "group_name": "商户与经纪人",
          "permissions": [
            {
              "key": "merchant.store.view",
              "label": "商户门店 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "merchant.store.create",
              "label": "商户门店 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": true
            },
            {
              "key": "merchant.store.update",
              "label": "商户门店 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": true
            },
            {
              "key": "merchant.store.delete",
              "label": "商户门店 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": true
            },
            {
              "key": "merchant.store.export",
              "label": "商户门店 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": true
            }
          ]
        },
        {
          "resource": "merchant.agent",
          "name": "门店经纪人",
          "group_key": "merchant",
          "group_name": "商户与经纪人",
          "permissions": [
            {
              "key": "merchant.agent.view",
              "label": "门店经纪人 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "merchant.agent.create",
              "label": "门店经纪人 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": true
            },
            {
              "key": "merchant.agent.update",
              "label": "门店经纪人 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": true
            },
            {
              "key": "merchant.agent.delete",
              "label": "门店经纪人 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": true
            },
            {
              "key": "merchant.agent.export",
              "label": "门店经纪人 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": true
            }
          ]
        }
      ]
    },
    {
      "key": "finance",
      "name": "财务与绩效",
      "resources": [
        {
          "resource": "finance.order",
          "name": "财务订单",
          "group_key": "finance",
          "group_name": "财务与绩效",
          "permissions": [
            {
              "key": "finance.order.view",
              "label": "财务订单 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": true
            },
            {
              "key": "finance.order.create",
              "label": "财务订单 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": false
            },
            {
              "key": "finance.order.update",
              "label": "财务订单 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": false
            },
            {
              "key": "finance.order.delete",
              "label": "财务订单 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": false
            },
            {
              "key": "finance.order.export",
              "label": "财务订单 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": false
            }
          ]
        },
        {
          "resource": "performance.commission",
          "name": "绩效佣金",
          "group_key": "finance",
          "group_name": "财务与绩效",
          "permissions": [
            {
              "key": "performance.commission.view",
              "label": "绩效佣金 查看",
              "action": "view",
              "action_label": "查看",
              "applicable": false
            },
            {
              "key": "performance.commission.create",
              "label": "绩效佣金 新增",
              "action": "create",
              "action_label": "新增",
              "applicable": false
            },
            {
              "key": "performance.commission.update",
              "label": "绩效佣金 编辑",
              "action": "update",
              "action_label": "编辑",
              "applicable": false
            },
            {
              "key": "performance.commission.delete",
              "label": "绩效佣金 删除",
              "action": "delete",
              "action_label": "删除",
              "applicable": false
            },
            {
              "key": "performance.commission.export",
              "label": "绩效佣金 导出",
              "action": "export",
              "action_label": "导出",
              "applicable": false
            }
          ]
        }
      ]
    }
  ]
};

const APPLICABLE_KEYS: string[] = [
  "order.appointment.view",
  "order.appointment.create",
  "order.appointment.update",
  "order.appointment.delete",
  "order.appointment.export",
  "order.dispatch.view",
  "order.dispatch.create",
  "order.dispatch.update",
  "order.dispatch.delete",
  "order.dispatch.export",
  "order.case.view",
  "order.case.create",
  "order.case.update",
  "order.case.delete",
  "order.case.export",
  "bank.branch.view",
  "bank.branch.create",
  "bank.branch.update",
  "bank.branch.delete",
  "bank.branch.export",
  "bank.loan_officer.view",
  "bank.loan_officer.create",
  "bank.loan_officer.update",
  "bank.loan_officer.delete",
  "bank.loan_officer.export",
  "bank.policy.view",
  "bank.policy.create",
  "bank.policy.update",
  "bank.policy.delete",
  "bank.policy.export",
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
  "finance.order.view",
];

const OPERATIONS_KEYS: string[] = [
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
  "merchant.agent.view",
  "finance.order.view",
];

const FINANCE_KEYS = ["finance.order.view", "order.appointment.view", "order.case.view"];
const SALES_KEYS = [
  "order.appointment.view",
  "order.appointment.create",
  "order.appointment.update",
  "order.case.view",
  "merchant.store.view",
];

const NOW = "2026-12-03T10:20:00+08:00";

export const MOCK_ROLES: RoleSummary[] = [
  {
    id: 1,
    code: "admin",
    name: "管理员",
    description: "全量功能、全量数据与系统配置",
    is_builtin: true,
    data_scope: "all",
    member_count: 3,
    updated_at: NOW,
    updated_by: 1,
    updated_by_name: "陈知行",
  },
  {
    id: 2,
    code: "operations",
    name: "跟单人（运营）",
    description: "全部订单、配单、案件进度与银行政策",
    is_builtin: true,
    data_scope: "all_orders",
    member_count: 8,
    updated_at: NOW,
    updated_by: 1,
    updated_by_name: "陈知行",
  },
  {
    id: 3,
    code: "finance",
    name: "财务",
    description: "财务订单、应收应付与绩效锁定",
    is_builtin: true,
    data_scope: "finance",
    member_count: 5,
    updated_at: NOW,
    updated_by: 1,
    updated_by_name: "陈知行",
  },
  {
    id: 4,
    code: "sales",
    name: "销售 / 报单人",
    description: "本人订单、本人维护门店与业务确认",
    is_builtin: true,
    data_scope: "self_store",
    member_count: 24,
    updated_at: NOW,
    updated_by: 1,
    updated_by_name: "陈知行",
  },
];

export const MOCK_ROLE_LIST: RoleListResponse = {
  items: MOCK_ROLES,
  role_count: MOCK_ROLES.length,
  member_total: 36,
};

function grantedOf(code: string): string[] {
  if (code === "admin") return APPLICABLE_KEYS;
  if (code === "operations") return OPERATIONS_KEYS;
  if (code === "finance") return FINANCE_KEYS;
  if (code === "sales") return SALES_KEYS;
  return [];
}

export function mockRoleDetail(role: RoleSummary): RoleDetail {
  const granted = new Set(grantedOf(role.code));
  const states = MOCK_PERMISSION_CATALOG.groups.flatMap((group) =>
    group.resources.flatMap((resource) =>
      resource.permissions.map((permission) => ({
        key: permission.key,
        granted: permission.applicable && granted.has(permission.key),
        applicable: permission.applicable,
      })),
    ),
  );
  return {
    ...role,
    permissions: states,
    granted_count: states.filter((item) => item.granted && item.applicable).length,
  };
}

export const MOCK_ROLE_MEMBERS: RoleMemberList = {
  items: [
    {
      id: 11,
      name: "沈嘉禾",
      account: "shenjh",
      phone_masked: "137****6621",
      department: { id: 1, name: "运营中心" },
      status: "active",
      last_login_at: "2026-12-03T09:12:00+08:00",
      roles: ["跟单人（运营）"],
    },
    {
      id: 12,
      name: "许文澜",
      account: "xuwl",
      phone_masked: "135****3390",
      department: { id: 2, name: "运营二部" },
      status: "active",
      last_login_at: "2026-12-02T18:40:00+08:00",
      roles: ["跟单人（运营）"],
    },
    {
      id: 13,
      name: "顾清和",
      account: "guqh",
      phone_masked: "133****8842",
      department: { id: 3, name: "风险管理部" },
      status: "disabled",
      last_login_at: null,
      roles: ["跟单人（运营）", "财务"],
    },
  ],
  total: 3,
  page: 1,
  page_size: 9,
};
