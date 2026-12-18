export type NavIcon =
  | "dashboard"
  | "appointments"
  | "orders"
  | "banks"
  | "merchants"
  | "finance"
  | "settlements-bank"
  | "settlements-employee"
  | "reminders"
  | "imports"
  | "performance"
  | "users"
  | "roles"
  | "audit";

export type NavItem = {
  label: string;
  href: string;
  icon: NavIcon;
  badge?: "users" | "roles" | "reminders";
  /** 有该权限码时才在侧栏显示；未设置表示所有登录用户可见。 */
  permission?: string;
  /** 需要同时具备的权限码（与 permission 二选一）。 */
  permissions?: string[];
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "总览",
    items: [{ label: "工作台", href: "/", icon: "dashboard" }],
  },
  {
    label: "业务",
    items: [
      { label: "按揭订单", href: "/orders", icon: "orders" },
      { label: "销售报单", href: "/sales/new", icon: "appointments", permission: "order.appointment.create" },
      { label: "我的订单", href: "/sales/orders", icon: "orders", permission: "order.appointment.view" },
    ],
  },
  {
    label: "基础数据",
    items: [
      {
        label: "合作银行",
        href: "/banks",
        icon: "banks",
        permissions: ["bank.branch.view", "bank.policy.view"],
      },
      {
        label: "信贷员名册",
        href: "/officers",
        icon: "users",
        permission: "bank.loan_officer.view",
      },
    ],
  },
  {
    label: "商户门店",
    items: [
      {
        label: "门店名册",
        href: "/merchant/stores",
        icon: "merchants",
        permission: "merchant.store.view",
      },
      {
        label: "经纪人名册",
        href: "/merchant/agents",
        icon: "users",
        permission: "merchant.agent.view",
      },
    ],
  },
  {
    label: "财务与绩效",
    items: [
      {
        label: "财务订单",
        href: "/finance/orders",
        icon: "finance",
        permission: "finance.order.view",
      },
      {
        label: "银行结算",
        href: "/finance/bank-settlements",
        icon: "settlements-bank",
        permission: "finance.order.view",
      },
      {
        label: "员工结算",
        href: "/finance/employee-settlements",
        icon: "settlements-employee",
        permission: "finance.order.view",
      },
      {
        label: "到期提醒",
        href: "/finance/reminders",
        icon: "reminders",
        permission: "finance.order.view",
        badge: "reminders",
      },
      {
        label: "回款导入",
        href: "/finance/imports",
        icon: "imports",
        permission: "finance.order.view",
      },
      { label: "绩效佣金", href: "/performance", icon: "performance", permission: "finance.order.view" },
    ],
  },
  {
    label: "系统管理",
    items: [
      { label: "用户管理", href: "/system/users", icon: "users", badge: "users", permission: "system.user.view" },
      { label: "角色权限", href: "/system/roles", icon: "roles", badge: "roles", permission: "system.role.view" },
      { label: "操作日志", href: "/system/audit", icon: "audit", permission: "system.audit.view" },
    ],
  },
];

export function isNavActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function getBreadcrumb(pathname: string): { parent: string; current: string } {
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (isNavActive(pathname, item.href)) return { parent: group.label, current: item.label };
    }
  }
  if (pathname === "/account") return { parent: "账户中心", current: "个人信息" };
  if (pathname.startsWith("/system")) return { parent: "系统管理", current: "用户与权限" };
  return { parent: "总览", current: "工作台" };
}
