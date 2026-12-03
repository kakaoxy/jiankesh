export type NavIcon =
  | "dashboard"
  | "appointments"
  | "dispatch"
  | "orders"
  | "cases"
  | "banks"
  | "merchants"
  | "finance"
  | "imports"
  | "performance"
  | "users"
  | "roles"
  | "audit";

export type NavItem = {
  label: string;
  href: string;
  icon: NavIcon;
  badge?: "users" | "roles";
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
      { label: "报单预约", href: "/appointments", icon: "appointments" },
      { label: "派单大厅", href: "/dispatch", icon: "dispatch" },
      { label: "按揭订单", href: "/orders", icon: "orders" },
      { label: "案件进度", href: "/cases", icon: "cases" },
    ],
  },
  {
    label: "基础数据",
    items: [
      { label: "合作银行", href: "/banks", icon: "banks" },
      { label: "商户门店", href: "/merchants", icon: "merchants" },
    ],
  },
  {
    label: "财务与绩效",
    items: [
      { label: "财务订单", href: "/finance/orders", icon: "finance" },
      { label: "回款导入", href: "/finance/imports", icon: "imports" },
      { label: "绩效佣金", href: "/performance", icon: "performance" },
    ],
  },
  {
    label: "系统管理",
    items: [
      { label: "用户管理", href: "/system/users", icon: "users", badge: "users" },
      { label: "角色权限", href: "/system/roles", icon: "roles", badge: "roles" },
      { label: "操作日志", href: "/system/audit", icon: "audit" },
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
  if (pathname.startsWith("/system")) return { parent: "系统管理", current: "用户与权限" };
  return { parent: "总览", current: "工作台" };
}
