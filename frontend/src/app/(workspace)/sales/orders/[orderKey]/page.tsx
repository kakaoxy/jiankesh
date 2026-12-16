import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { SalesReviewScreen } from "@/components/custom/orders/sales-review-screen";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ orderKey: string }> }): Promise<Metadata> {
  const { orderKey } = await params;
  return { title: `业务确认 ${orderKey} | 间客权证` };
}

export default async function SalesReviewPage({ params }: { params: Promise<{ orderKey: string }> }) {
  const session = await getCurrentUser();
  if (!session?.user.permissions.includes("order.appointment.view")) return <ForbiddenState />;
  const { orderKey } = await params;
  return (
    <SalesReviewScreen
      orderKey={decodeURIComponent(orderKey)}
      canConfirm={session.user.permissions.includes("order.appointment.update")}
      canUpdate={session.user.permissions.includes("order.case.update")}
      currentUserId={session.user.id}
    />
  );
}
