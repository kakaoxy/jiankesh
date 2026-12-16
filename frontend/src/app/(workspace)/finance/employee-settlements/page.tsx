import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { EmployeeSettlementsClient } from "@/components/custom/finance/settlements/employee-settlements-client";
import type { FinanceEmployeeSettlementsResponse } from "@/lib/api/finance";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

// 会话与汇总数据按请求在服务端读取，不参与预渲染。
export const instant = false;

export const metadata: Metadata = {
  title: "员工结算 · 间客权证",
};

export default async function EmployeeSettlementsPage() {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/finance/employee-settlements");
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }

  const result = await serverGet<FinanceEmployeeSettlementsResponse>(
    "/finance/settlements/employees",
  );

  return <EmployeeSettlementsClient data={result.ok ? result.data : null} failed={!result.ok} />;
}
