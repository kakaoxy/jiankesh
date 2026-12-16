import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/custom/app-shell";
import { DATA_SCOPE_LABELS } from "@/lib/data-scope";
import type { FinanceReminderSummary } from "@/lib/api/finance";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

// 工作台布局按服务端会话渲染用户信息与权限，属于阻塞式路由，不参与预渲染。
export const instant = false;

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const currentPath = (await headers()).get("x-current-path") ?? "/";
  const session = await getCurrentUser();

  if (!session) {
    // 带 Cookie 仍取不到会话说明会话已失效，回登录页时给出过期提示。
    const hasSessionCookie = (await cookies()).has("jk_session");
    const reason = hasSessionCookie ? "&reason=expired" : "";
    redirect(`/login?returnTo=${encodeURIComponent(currentPath)}${reason}`);
  }

  if (session.must_change_password) {
    // 未改初始密码不得进入工作台；回登录页重新验证后由强制改密弹窗接管。
    redirect(`/login?returnTo=${encodeURIComponent(currentPath)}&reason=pending`);
  }

  const { user } = session;
  const primaryRole = user.roles[0];
  const dataScopeLabel =
    user.effective_scopes.map((scope) => DATA_SCOPE_LABELS[scope] ?? scope).join("、") || "本人";
  const hasFinanceAccess = user.permissions.includes("finance.order.view");
  const reminderSummary = hasFinanceAccess
    ? await serverGet<FinanceReminderSummary>("/finance/reminders/summary")
    : null;
  const reminderCount = hasFinanceAccess
    ? reminderSummary?.ok
      ? reminderSummary.data.reminder_count
      : 0
    : null;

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
      reminderCount={reminderCount}
    >
      {children}
    </AppShell>
  );
}
