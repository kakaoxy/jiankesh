"use client";

import * as React from "react";
import { Calculator } from "lucide-react";

import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import { costBadgeText } from "@/components/custom/finance/order-shared";
import type { FinanceOrderDetailResponse } from "@/lib/api/finance";
import { formatAmount, toAmountNumber } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import { CARD_PAD_CLASS } from "./shared";

export function CostCard({ detail }: { detail: FinanceOrderDetailResponse }) {
  const numeric = toAmountNumber(detail.cost_amount);
  const amountText =
    numeric < 0 ? `−¥${formatAmount(Math.abs(numeric))}` : `¥${formatAmount(detail.cost_amount)}`;
  const badge = costBadgeText(detail);
  const costNote = detail.cost_note?.trim() ? detail.cost_note.trim() : "未登记";

  return (
    <section
      className={cn(FINANCE_CARD_CLASS, CARD_PAD_CLASS)}
      aria-labelledby="finance-cost-title"
    >
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden="true"
          className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface text-muted-foreground"
        >
          <Calculator className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="finance-cost-title"
              className="m-0 text-[16px] leading-6 font-bold text-foreground"
            >
              成本金额 · 不计入本财务订单
            </h2>
            {badge ? (
              <span className="inline-flex h-5 items-center rounded-full bg-pill-grey px-2 text-[12px] leading-none font-medium text-pill-grey-ink">
                {badge}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 mb-0 text-[13px] leading-5 font-medium break-words text-foreground tabular-nums">
            本单成本金额 {amountText} · {detail.has_cost ? "有成本" : "无成本"} · 成本备注：
            {costNote}
          </p>
          <p className="mt-1.5 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            成本金额与成本备注取自签单确认「政策与成本」，归属另一笔交易/金融类应收应扣，不参与本单应收应付、不冲减余额；仅随订单筛选与导出显示；销售提成由绩效佣金单独结算。
          </p>
        </div>
      </div>
    </section>
  );
}
