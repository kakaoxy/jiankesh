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
  const permissions = session?.user.permissions ?? [];
  // 030：报单人（order.appointment.view）可随时查看本人订单详情；订单归属与脱敏仍由后端 sales_id 数据范围校验。
  if (!permissions.includes("order.case.view") && !permissions.includes("order.appointment.view")) {
    return <ForbiddenState />;
  }
  const { orderKey } = await params;
  return (
    <OrderDetailScreen
      orderKey={orderKey}
      canUpdate={permissions.includes("order.case.update")}
      canDispatch={permissions.includes("order.dispatch.update")}
      canSalesConfirm={permissions.includes("order.appointment.update")}
      canEditSalesAllocation={permissions.includes("order.sales_allocation.update")}
      currentUserId={session?.user.id}
    />
  );
}
