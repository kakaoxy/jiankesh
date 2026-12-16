import type { Metadata } from "next";
import { Suspense } from "react";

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
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4">
          <div className="h-[68px] animate-pulse rounded-[12px] bg-surface-hover" />
          <div className="h-[420px] animate-pulse rounded-[12px] bg-surface-hover" />
        </div>
      }
    >
      <SalesOrdersList
        canConfirm={session.user.permissions.includes("order.appointment.update")}
        canUpdate={session.user.permissions.includes("order.case.update")}
        userId={session.user.id}
      />
    </Suspense>
  );
}
