import type * as React from 'react';

export interface NavItem {
  /** 导航文案，业务词（订单作业台、合作银行）。 */
  label: string;
  /** 目标路由。 */
  href: string;
  /** lucide 图标名，16px，currentColor。 */
  icon?: string;
}

export interface NavGroup {
  /** 分组标签，9.5px 大写间距，白 36%。 */
  label: string;
  items: NavItem[];
}

export interface AppShellProps {
  /** 分组导航；≤960px（`bp-compact`）时整组隐藏。 */
  groups: NavGroup[];
  /** 当前项 href，用于 `sidebar-primary` 选中态。 */
  current: string;
  /** 面包屑，最后一级为当前页。 */
  breadcrumb?: string[];
  /** 顶栏右侧动作（通知、头像），置于搜索框之后。 */
  headerActions?: React.ReactNode;
  /** 内容区，自动套 1400 容器与 `container-padding`。 */
  children?: React.ReactNode;
}

export declare function AppShell(props: AppShellProps): React.ReactElement;
