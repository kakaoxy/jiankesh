import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { WorkbenchClient } from "@/components/custom/workbench/workbench-client";
import type {
  WorkbenchFinanceResponse,
  WorkbenchSigningResponse,
} from "@/lib/api/workbench";
import { todayShanghai } from "@/lib/finance/format";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

// 会话与工作台首屏按请求在服务端读取，不参与预渲染。
export const instant = false;

export const metadata: Metadata = {
  title: "工作台 · 间客权证",
};

export default async function HomePage() {
  const session = await getCurrentUser();
  if (!session) {
    redirect("/login?returnTo=/");
  }

  const canViewFinance = session.user.permissions.includes("finance.order.view");
  const initialMonth = todayShanghai().slice(0, 7);
  const query = `?month=${encodeURIComponent(initialMonth)}`;

  // 签单与财务（仅财务权限）首屏并行读取，避免串行瀑布。
  const [signingResult, financeResult] = await Promise.all([
    serverGet<WorkbenchSigningResponse>(`/workbench/signing${query}`),
    canViewFinance
      ? serverGet<WorkbenchFinanceResponse>(`/workbench/finance${query}`)
      : Promise.resolve(null),
  ]);

  // 财务接口返回 403 时按无权限处理：不展示页签，也不以 0 / 空态替代。
  const financeForbidden =
    financeResult !== null && !financeResult.ok && financeResult.status === 403;
  const financeAccess = canViewFinance && !financeForbidden;

  return (
    <WorkbenchClient
      initialSigning={signingResult.ok ? signingResult.data : null}
      initialFinance={financeAccess && financeResult?.ok ? financeResult.data : null}
      signingFailed={!signingResult.ok}
      financeFailed={financeAccess && financeResult !== null && !financeResult.ok}
      financeAccess={financeAccess}
      initialMonth={initialMonth}
    />
  );
}
