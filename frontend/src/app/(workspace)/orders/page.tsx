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
      <div className="h-[68px] animate-pulse rounded-[12px] bg-surface-hover" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-[120px] animate-pulse rounded-[12px] bg-surface-hover" />
        ))}
      </div>
      <div className="h-[420px] animate-pulse rounded-[12px] bg-surface-hover" />
    </div>
  );
}

export default async function OrdersPage() {
  const session = await getCurrentUser();
  const permissions = session?.user.permissions ?? [];
  // 只有 appointment.view 的角色（非纯 sales）也必须走 sales scope，否则后端按全量口径要求 case.view。
  const canViewCases = permissions.includes("order.case.view");
  if (!canViewCases && !permissions.includes("order.appointment.view")) {
    return <ForbiddenState />;
  }
  return (
    <Suspense fallback={<BoardFallback />}>
      <OrdersBoard
        scope={canViewCases ? undefined : "sales"}
        canUpdate={permissions.includes("order.case.update")}
        canDispatch={permissions.includes("order.dispatch.update")}
        canConfirm={permissions.includes("order.appointment.update")}
        currentUserId={session?.user.id}
      />
    </Suspense>
  );
}
