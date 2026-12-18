import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { PerformanceClient } from "@/components/custom/performance/performance-client";
import type { PerformanceOverview } from "@/lib/api/performance";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

// 绩效规则/结算会随业务确认、回款与取消变化，首屏必须按请求实时读取。
export const instant = false;

export const metadata: Metadata = {
  title: "绩效佣金 · 间客权证",
};

export default async function PerformancePage() {
  const session = await getCurrentUser();
  if (!session) {
    redirect("/login?returnTo=/performance");
  }
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }
  const result = await serverGet<PerformanceOverview>("/performance/overview");
  return (
    <PerformanceClient
      initialOverview={result.ok ? result.data : null}
      failed={!result.ok}
    />
  );
}
