import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { OrdersListClient } from "@/components/custom/finance/orders/list/orders-list-client";
import type {
  FinanceOrderListResponse,
  FinanceSelectableIdsResponse,
} from "@/lib/api/finance";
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

  // 列表与「全选当前筛选」所需的全量可处理 ID 并行取：首屏即可全选，避免挂载后二次请求造成的短暂禁用。
  const [result, selectable] = await Promise.all([
    serverGet<FinanceOrderListResponse>("/finance/orders"),
    serverGet<FinanceSelectableIdsResponse>("/finance/orders/selectable-ids"),
  ]);
  return (
    <OrdersListClient
      initial={result.ok ? result.data : null}
      initialSelectableIds={selectable.ok ? selectable.data.ids : null}
      failed={!result.ok}
    />
  );
}
