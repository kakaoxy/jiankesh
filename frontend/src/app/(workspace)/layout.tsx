import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/custom/app-shell";
import { getCurrentUser } from "@/lib/session";

const DATA_SCOPE_LABELS: Record<string, string> = {
  all: "全量数据",
  all_orders: "全部订单",
  finance: "财务数据",
  department: "本部门及下属",
  self_store: "本人及门店",
  self: "本人",
};

// 工作台布局按服务端会话渲染用户信息与权限，属于阻塞式路由，不参与预渲染。
export const instant = false;

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const currentPath = (await headers()).get("x-current-path") ?? "/";
  const session = await getCurrentUser();

  if (!session) {
    redirect(`/login?returnTo=${encodeURIComponent(currentPath)}`);
  }

  if (session.must_change_password) {
    // 未改初始密码不得进入工作台；回登录页重新验证后由强制改密弹窗接管。
    redirect(`/login?returnTo=${encodeURIComponent(currentPath)}&reason=pending`);
  }

  const { user } = session;
  const primaryRole = user.roles[0];
  const dataScopeLabel =
    user.effective_scopes.map((scope) => DATA_SCOPE_LABELS[scope] ?? scope).join("、") || "本人";

  return (
    <AppShell
      user={{
        name: user.name,
        roleLabel: primaryRole?.name ?? "未分配角色",
        dataScopeLabel,
        isAdmin: user.roles.some((role) => role.code === "admin"),
      }}
      permissions={user.permissions}
      userCount={null}
      roleCount={null}
    >
      {children}
    </AppShell>
  );
}
