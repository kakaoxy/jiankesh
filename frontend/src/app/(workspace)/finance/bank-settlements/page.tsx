import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { BankSettlementsClient } from "@/components/custom/finance/settlements/bank-settlements-client";
import type { FinanceBankSettlementsResponse } from "@/lib/api/finance";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

// 会话与汇总数据按请求在服务端读取，不参与预渲染。
export const instant = false;

export const metadata: Metadata = {
  title: "银行结算 · 间客权证",
};

export default async function BankSettlementsPage() {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/finance/bank-settlements");
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }

  const result = await serverGet<FinanceBankSettlementsResponse>("/finance/settlements/bank");

  return <BankSettlementsClient data={result.ok ? result.data : null} failed={!result.ok} />;
}
