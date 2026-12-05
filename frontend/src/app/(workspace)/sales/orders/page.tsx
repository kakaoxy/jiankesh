import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { getCurrentUser } from "@/lib/session";

import { SalesOrdersList } from "@/components/custom/orders/sales-orders-list";

export const instant = false;

export const metadata: Metadata = {
  title: "我的订单 | 间客权证",
};

export default async function SalesOrdersPage() {
  const session = await getCurrentUser();
  if (!session?.user.permissions.includes("order.appointment.view")) return <ForbiddenState />;
  return <SalesOrdersList />;
}
