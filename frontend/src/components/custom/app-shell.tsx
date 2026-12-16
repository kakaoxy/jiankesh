import type { ReactNode } from "react";

import { AppHeader } from "@/components/custom/app-header";
import { Sidebar, type ShellUser } from "@/components/custom/app-sidebar";

export type { ShellUser };

export function AppShell({
  user,
  permissions,
  userCount,
  roleCount,
  reminderCount,
  children,
}: {
  user: ShellUser;
  permissions: string[];
  userCount?: number | null;
  roleCount?: number | null;
  reminderCount?: number | null;
  children: ReactNode;
}) {
  return (
    <div className="app-shell">
      <Sidebar
        permissions={permissions}
        userCount={userCount}
        roleCount={roleCount}
        reminderCount={reminderCount}
      />
      <div className="app-column">
        <AppHeader user={user} reminderCount={reminderCount} />
        <main className="app-main">{children}</main>
      </div>
    </div>
  );
}
