import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { OrdersBoard } from "@/components/custom/orders/orders-board";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export const metadata: Metadata = {
  title: "按揭订单 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getCurrentUser();
  if (!session?.user.permissions.includes("order.case.view")) return <ForbiddenState />;
  const params = await searchParams;
  return <OrdersBoard initialTab={first(params, "tab")} />;
}
