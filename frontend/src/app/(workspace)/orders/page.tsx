import type { Metadata } from "next";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { OrdersBoard } from "@/components/custom/orders/orders-board";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export const metadata: Metadata = {
  title: "按揭订单 · 间客权证",
};

function BoardFallback() {
  return (
    <div className="flex flex-col gap-[18px]">
      <div className="h-[68px] animate-pulse rounded-[10px] bg-[#f4f2f0]" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-[120px] animate-pulse rounded-[10px] bg-[#f4f2f0]" />
        ))}
      </div>
      <div className="h-[420px] animate-pulse rounded-[10px] bg-[#f4f2f0]" />
    </div>
  );
}

export default async function OrdersPage() {
  const session = await getCurrentUser();
  const permissions = session?.user.permissions ?? [];
  if (!permissions.includes("order.case.view") && !permissions.includes("order.appointment.view")) {
    return <ForbiddenState />;
  }
  const roles = session?.user.roles ?? [];
  const salesOnly = roles.length > 0 && roles.every((role) => role.code === "sales");
  return (
    <Suspense fallback={<BoardFallback />}>
      <OrdersBoard scope={salesOnly ? "sales" : undefined} />
    </Suspense>
  );
}
