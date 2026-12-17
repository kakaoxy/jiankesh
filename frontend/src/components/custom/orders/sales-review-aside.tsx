"use client";

import { Clock3 } from "lucide-react";

import { Rail, StatusLine, Timeline } from "@/components/custom/orders/sales-review-parts";
import { CONFIRM_LABELS, CONFIRM_TONES } from "@/lib/orders/presentation";
import type { BusinessConfirmStatus, Order } from "@/lib/orders/types";

export function SalesReviewAside({
  order,
  status,
  rejected,
  canConfirm,
  disbursementLabel,
  financeUnlocked,
}: {
  order: Order;
  status: BusinessConfirmStatus;
  rejected: boolean;
  canConfirm: boolean;
  disbursementLabel: string;
  financeUnlocked: boolean;
}) {
  return (
    <aside className="flex min-w-0 flex-col gap-3.5">
      <Rail title="当前状态">
        <div className="space-y-2.5">
          <StatusLine label="业务确认" value={CONFIRM_LABELS[status]} tone={CONFIRM_TONES[status]} />
          <StatusLine
            label="放款"
            value={disbursementLabel}
            tone={disbursementLabel === "已放款" ? "green" : disbursementLabel === "未放款" ? "grey" : "amber"}
          />
          <StatusLine
            label="归档"
            value={order.stage === "done" ? "已归档" : financeUnlocked ? "可归档" : "锁定"}
            tone={financeUnlocked ? "green" : "grey"}
          />
          <StatusLine
            label="财务结算"
            value={financeUnlocked ? "可结算" : "锁定"}
            tone={financeUnlocked ? "green" : "grey"}
          />
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-[8px] bg-secondary px-2.5 py-2 text-[12px] text-muted-foreground">
          <Clock3 aria-hidden="true" className="size-3 shrink-0" />
          {status === "pending"
            ? rejected
              ? canConfirm
                ? "待您复核审批未通过信息、成本与对接经纪人。"
                : "待报单人复核审批未通过信息、成本与对接经纪人。"
              : canConfirm
                ? "待您复核实际审批金额、放款条件、成本与对接经纪人。"
                : "待报单人复核实际审批金额、放款条件、成本与对接经纪人。"
            : "确认结果已同步跟单人与财务。"}
        </div>
        <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">
          销售端不展示机构全称、信贷员与内部政策；如需调整签单机构，请联系跟单人发起改派。
        </p>
      </Rail>

      <Rail title="订单动态">
        <Timeline items={order.timeline} />
      </Rail>

      <Rail title="跟单人">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-full bg-secondary text-[12px] font-semibold text-foreground">{(order.owner || "未")[0]}</span>
          <div>
            <p className="text-[13px] font-semibold text-foreground">{order.owner || "未分配"}</p>
            <p className="text-[12px] text-muted-foreground">跟单人</p>
          </div>
        </div>
      </Rail>

      <div className="rounded-[8px] border bg-pill-amber px-3 py-2.5 text-[12px] leading-[1.55] text-pill-amber-ink">
        {rejected
          ? "业务确认会实时写入订单；审批未通过单确认后不解锁归档与绩效，跟单人可重新登记审批。"
          : "业务确认会实时写入订单；确认后解锁归档与绩效，驳回后由跟单人修正。"}
      </div>
    </aside>
  );
}
