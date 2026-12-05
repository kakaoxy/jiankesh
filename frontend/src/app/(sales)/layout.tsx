import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { SalesShell } from "@/components/custom/orders/sales-shell";
import { getCurrentUser } from "@/lib/session";

// 销售端独立浅色外壳：仍复用同一会话校验，禁止未登录访问。
export const instant = false;

export default async function SalesLayout({ children }: { children: ReactNode }) {
  const currentPath = (await headers()).get("x-current-path") ?? "/sales/orders";
  const session = await getCurrentUser();

  if (!session) {
    const hasSessionCookie = (await cookies()).has("jk_session");
    const reason = hasSessionCookie ? "&reason=expired" : "";
    redirect(`/login?returnTo=${encodeURIComponent(currentPath)}${reason}`);
  }

  if (session.must_change_password) {
    redirect(`/login?returnTo=${encodeURIComponent(currentPath)}&reason=pending`);
  }

  const { user } = session;

  return (
    <SalesShell
      user={{
        name: user.name,
        roleLabel: user.roles[0]?.name ?? "报单人",
        storeName: user.department?.name || "陆家嘴门店",
      }}
    >
      {children}
    </SalesShell>
  );
}
