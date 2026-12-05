import type { Metadata } from "next";

import { OrdersBoard } from "@/components/custom/orders/orders-board";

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
  const params = await searchParams;
  return <OrdersBoard initialTab={first(params, "tab")} />;
}
