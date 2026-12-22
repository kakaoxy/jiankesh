import type { ReactNode } from "react";

import { AppHeader } from "@/components/custom/app-header";
import { Sidebar, type ShellUser } from "@/components/custom/app-sidebar";
import { ContractToolProvider } from "@/components/custom/contract-tool/contract-tool-provider";

export function AppShell({
  user,
  permissions,
  hasContractToolAccess,
  userCount,
  roleCount,
  reminderBell,
  reminderBadge,
  children,
}: {
  user: ShellUser;
  permissions: string[];
  /** 063：合同工具入口仅管理员与签约员角色渲染。 */
  hasContractToolAccess: boolean;
  userCount?: number | null;
  roleCount?: number | null;
  /** 顶栏到期提醒铃铛（财务/管理员由服务端 Slot 流式注入；缺省为非财务通知按钮）。 */
  reminderBell?: ReactNode;
  /** 侧栏「到期提醒」导航角标（服务端 Slot；加载中/失败不显示）。 */
  reminderBadge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ContractToolProvider>
      <div className="app-shell">
        <Sidebar
          permissions={permissions}
          userCount={userCount}
          roleCount={roleCount}
          reminderBadge={reminderBadge}
        />
        <div className="app-column">
          <AppHeader
            user={user}
            hasContractToolAccess={hasContractToolAccess}
            reminderBell={reminderBell}
          />
          <main className="app-main">{children}</main>
        </div>
      </div>
    </ContractToolProvider>
  );
}
