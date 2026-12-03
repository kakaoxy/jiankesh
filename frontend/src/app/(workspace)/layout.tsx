import type { ReactNode } from "react";

import { AppShell } from "@/components/custom/app-shell";

const DEMO_USER = {
  name: "陈知行",
  roleLabel: "管理员",
  dataScopeLabel: "全量数据",
  isAdmin: true,
};

const DEMO_PERMISSIONS = [
  "system.user.view",
  "system.user.create",
  "system.user.update",
  "system.user.disable",
  "system.user.reset_password",
  "system.user.export",
  "system.role.view",
  "system.role.create",
  "system.role.update",
  "system.role.delete",
  "system.audit.view",
  "system.audit.export",
];

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell user={DEMO_USER} permissions={DEMO_PERMISSIONS} userCount={36} roleCount={4}>
      {children}
    </AppShell>
  );
}
