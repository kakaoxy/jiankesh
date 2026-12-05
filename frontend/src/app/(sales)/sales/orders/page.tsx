import type { Metadata } from "next";

import { SalesOrdersList } from "@/components/custom/orders/sales-orders-list";

export const instant = false;

export const metadata: Metadata = {
  title: "我的订单 | 间客权证",
};

export default function SalesOrdersPage() {
  return <SalesOrdersList />;
}
