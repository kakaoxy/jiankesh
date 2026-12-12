"use client";

import { SalesPolicyTagList } from "@/components/custom/orders/sales-policy-tags";
import { formatMoney } from "@/lib/orders/presentation";
import type { SalesPolicyDetail } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

/**
 * 业务确认卡内的只读「销售政策」信息条：内部订单详情与销售端复核页共用（024）。
 * 031：政策构成改为标签行 + 独立合计，未享受项显示「不享受」；合计在签单时为预估，
 * 放款登记后按商贷放款额重算并回写 sales_policy_amount。
 */
export function SalesPolicySummary({
  detail,
  fallback,
  className,
}: {
  detail?: SalesPolicyDetail;
  fallback?: string;
  className?: string;
}) {
  return (
    <section className={cn("border-t border-divider-users/70 pt-2.5", className)} aria-label="销售政策">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[9px] font-medium text-muted-foreground">销售政策</p>
        <p className="text-[8.5px] text-muted-foreground">签单预估 · 以放款商贷额结算</p>
      </div>
      {detail ? (
        <div className="mt-1.5 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <SalesPolicyTagList detail={detail} />
          <p className="flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-[9px] text-muted-foreground">销售政策合计</span>
            <strong className="text-[13px] font-semibold text-foreground">
              {formatMoney(detail.amount)} 元
            </strong>
          </p>
        </div>
      ) : (
        <p className="mt-1 text-[10.5px] font-medium text-foreground">{fallback?.trim() || "待补充"}</p>
      )}
    </section>
  );
}
