import { Suspense, type ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/custom/app-shell";
import {
  FinanceReminderBadge,
  FinanceReminderBell,
  FinanceReminderBellFallback,
} from "@/components/custom/finance/finance-reminder-summary";
import { DATA_SCOPE_LABELS } from "@/lib/data-scope";
import { CONTRACT_SIGNER_ROLE_CODE, getCurrentUser } from "@/lib/session";

// 工作台布局按服务端会话渲染用户信息与权限，属于阻塞式路由，不参与预渲染。
export const instant = false;

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  // 无依赖的动态读取并行：请求头与当前会话互不等待。
  const [headerStore, session] = await Promise.all([headers(), getCurrentUser()]);
  const currentPath = headerStore.get("x-current-path") ?? "/";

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
  const isAdmin = user.roles.some((role) => role.code === "admin");
  const dataScopeLabel =
    user.effective_scopes.map((scope) => DATA_SCOPE_LABELS[scope] ?? scope).join("、") || "本人";
  const hasFinanceAccess = user.permissions.includes("finance.order.view");
  // 063：合同工具仅管理员与签约员角色可用；无权限时连入口都不渲染。
  const hasContractToolAccess =
    isAdmin || user.roles.some((role) => role.code === CONTRACT_SIGNER_ROLE_CODE);

  return (
    <AppShell
      user={{
        name: user.name,
        roleLabel: primaryRole?.name ?? "未分配角色",
        dataScopeLabel,
        isAdmin,
      }}
      permissions={user.permissions}
      hasContractToolAccess={hasContractToolAccess}
      userCount={null}
      roleCount={null}
      // 提醒汇总用 Suspense 隔离为独立服务端组件：外壳与 children 先流式输出，不等待 summary。
      reminderBell={
        hasFinanceAccess ? (
          <Suspense fallback={<FinanceReminderBellFallback />}>
            <FinanceReminderBell />
          </Suspense>
        ) : undefined
      }
      reminderBadge={
        hasFinanceAccess ? (
          <Suspense fallback={null}>
            <FinanceReminderBadge />
          </Suspense>
        ) : undefined
      }
    >
      {children}
    </AppShell>
  );
}
