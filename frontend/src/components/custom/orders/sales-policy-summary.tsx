"use client";

import { cn } from "@/lib/utils";
import { formatMoney, formatRate, salesPolicyOptionLabel } from "@/lib/orders/presentation";
import type { SalesPolicyDetail, SalesPolicyMode, SalesPolicySide } from "@/lib/orders/types";

const SIDE_LABELS: Record<SalesPolicySide, string> = { pub: "对公", pri: "对私" };

function modeHint(mode: SalesPolicyMode | null): string {
  if (mode === "amount") return "按单固定金额";
  if (mode === "ratio") return "按商贷金额比例";
  return "未享受";
}

/**
 * 业务确认卡内的只读「给销售政策」信息条：内部订单详情与销售端复核页共用。
 * 合计取签单确认锁定的 sales_policy_amount，不按审批金额重算（024）。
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
    <section className={cn("border-t border-divider-users/70 pt-2.5", className)} aria-label="给销售政策">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[9px] font-medium text-muted-foreground">给销售政策</p>
        <p className="text-[8.5px] text-muted-foreground">签单确认锁定 · 只读</p>
      </div>
      {detail ? (
        <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
          <PolicyCell
            label="政策类型"
            value={`${SIDE_LABELS[detail.side]} ${formatRate(detail.rate)}`}
            hint={
              detail.pubSubsidy && detail.pubSubsidyRate !== null
                ? `含对公补贴 ${formatRate(detail.pubSubsidyRate)}`
                : "基础费率"
            }
          />
          <PolicyCell
            label="阶段政策"
            value={salesPolicyOptionLabel(detail.stageMode, detail.stageValue)}
            hint={modeHint(detail.stageMode)}
          />
          <PolicyCell
            label="特别政策"
            value={salesPolicyOptionLabel(detail.specialMode, detail.specialValue)}
            hint={modeHint(detail.specialMode)}
          />
          <PolicyCell
            label="销售政策合计"
            value={`${formatMoney(detail.amount)} 元`}
            hint={detail.versionNo !== null ? `签单锁定 · V${detail.versionNo}` : "签单锁定"}
          />
        </dl>
      ) : (
        <p className="mt-1 text-[10.5px] font-medium text-foreground">{fallback?.trim() || "待补充"}</p>
      )}
    </section>
  );
}

function PolicyCell({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[9px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[12px] font-semibold leading-[1.35] text-foreground">{value}</dd>
      <dd className="mt-0.5 truncate text-[8.5px] text-muted-foreground">{hint}</dd>
    </div>
  );
}
