import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { OrderDetailScreen } from "@/components/custom/orders/order-detail-screen";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ orderKey: string }> }): Promise<Metadata> {
  const { orderKey } = await params;
  return { title: `订单详情 ${orderKey} · 间客权证` };
}

export default async function OrderDetailPage({ params }: { params: Promise<{ orderKey: string }> }) {
  const session = await getCurrentUser();
  if (!session?.user.permissions.includes("order.case.view")) return <ForbiddenState />;
  const { orderKey } = await params;
  return (
    <OrderDetailScreen
      orderKey={orderKey}
      canUpdate={session.user.permissions.includes("order.case.update")}
      canDispatch={session.user.permissions.includes("order.dispatch.update")}
    />
  );
}
