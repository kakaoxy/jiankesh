"use client";

import { Pill } from "@/components/custom/orders/order-ui";
import { salesPolicyTags } from "@/lib/orders/presentation";
import type { SalesPolicyDetail } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

// 031：政策标签比状态标签更大（h-6 / 10.5px），保证各页面都能一眼看到政策构成。
const TAG_CLASS = "h-6 gap-1.5 px-2.5 text-[10.5px]";

/** 纯标签行：用于已有小标题的卡片/弹窗区块，避免重复小标题。 */
export function SalesPolicyTagList({
  detail,
  className,
}: {
  detail: SalesPolicyDetail;
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {salesPolicyTags(detail).map((tag) => (
        <li key={tag.key}>
          <Pill
            tone={tag.tone}
            dot={tag.applied}
            className={cn(TAG_CLASS, !tag.applied && "border-dashed opacity-80")}
          >
            {`${tag.label} ${tag.value}`}
          </Pill>
        </li>
      ))}
    </ul>
  );
}

/**
 * 「销售政策」小标题 + 标签行：政策与成本、签单侧栏/弹窗、审批右栏、成功页共用。
 * 历史订单没有结构化明细时退回锁定文本，不渲染标签、不显示 0 元合计。
 */
export function SalesPolicyTags({
  detail,
  fallback,
  hint,
  className,
}: {
  detail?: SalesPolicyDetail;
  fallback?: string | null;
  hint?: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label="销售政策" className={cn("min-w-0", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[9.5px] font-medium text-muted-foreground">销售政策</p>
        {hint ? <p className="text-[8.5px] text-muted-foreground">{hint}</p> : null}
      </div>
      {detail ? (
        <SalesPolicyTagList detail={detail} className="mt-1.5" />
      ) : (
        <p className="mt-1 text-[11px] font-medium text-foreground">{fallback?.trim() || "待补充"}</p>
      )}
    </div>
  );
}
