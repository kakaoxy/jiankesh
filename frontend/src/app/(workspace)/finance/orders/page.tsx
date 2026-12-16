import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { OrdersListClient } from "@/components/custom/finance/orders/list/orders-list-client";
import type { FinanceOrderListResponse } from "@/lib/api/finance";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

// 会话与财务订单首屏按请求在服务端读取，不参与预渲染。
export const instant = false;

export const metadata: Metadata = {
  title: "财务订单 · 间客权证",
};

export default async function FinanceOrdersPage() {
  const session = await getCurrentUser();
  if (!session) {
    redirect("/login?returnTo=/finance/orders");
  }
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }

  const result = await serverGet<FinanceOrderListResponse>("/finance/orders");
  return <OrdersListClient initial={result.ok ? result.data : null} failed={!result.ok} />;
}
