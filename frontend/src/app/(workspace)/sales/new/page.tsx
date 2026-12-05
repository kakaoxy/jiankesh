import type { Metadata } from "next";

import { NewOrderScreen } from "@/components/custom/orders/new-order-screen";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export const metadata: Metadata = {
  title: "新建报单 | 间客权证",
};

export default async function NewOrderPage() {
  const session = await getCurrentUser();
  return <NewOrderScreen salesName={session?.user.name ?? "沈嘉禾"} storeName={session?.user.department?.name || "陆家嘴门店"} />;
}
