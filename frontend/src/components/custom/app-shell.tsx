import type { ReactNode } from "react";

import { AppHeader } from "@/components/custom/app-header";
import { Sidebar, type ShellUser } from "@/components/custom/app-sidebar";

export type { ShellUser };

export function AppShell({
  user,
  permissions,
  userCount,
  roleCount,
  children,
}: {
  user: ShellUser;
  permissions: string[];
  userCount?: number | null;
  roleCount?: number | null;
  children: ReactNode;
}) {
  return (
    <div className="app-shell">
      <Sidebar user={user} permissions={permissions} userCount={userCount} roleCount={roleCount} />
      <div className="app-column">
        <AppHeader user={user} />
        <main className="app-main">{children}</main>
      </div>
    </div>
  );
}
