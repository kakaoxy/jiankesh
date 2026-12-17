"use client";

import { Info } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { FinanceModal } from "@/components/custom/finance/finance-ui";
import type { FinanceAdvanceSubsidyRequest, FinanceOrderListItem } from "@/lib/api/finance";
import {
  formatAmount,
  formatRate,
  toAmountNumber,
} from "@/lib/finance/format";
import { formatWanFromYuan } from "@/lib/money-display";

export type AdvanceMode = FinanceAdvanceSubsidyRequest["mode"];

export function AdvanceDialog({
  mode,
  targets,
  skippedCount,
  advanceRate,
  submitting,
  onClose,
  onConfirm,
}: {
  mode: AdvanceMode | null;
  targets: FinanceOrderListItem[];
  skippedCount: number;
  advanceRate: string;
  submitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const open = mode !== null && targets.length > 0;
  const isMark = mode === "mark";
  const delta = targets.reduce(
    (sum, item) =>
      sum +
      toAmountNumber(
        isMark ? item.advance_subsidy_if_marked : item.advance_subsidy_amount,
      ),
    0,
  );

  return (
    <FinanceModal
      open={open}
      onOpenChange={(next) => {
        if (!next && !submitting) onClose();
      }}
      title={isMark ? "批量标记「垫付补贴」" : "批量取消「垫付补贴」"}
      description={
        isMark
          ? "确认后为所选订单加计垫付补贴，并同步员工应付与到期提醒。"
          : "确认后从所选订单调减垫付补贴，并同步员工应付与到期提醒。"
      }
      submitting={submitting}
      widthClassName="w-[min(560px,calc(100vw-32px))]"
      footer={
        <>
          <ActionButton
            variant="secondary"
            size="md"
            onClick={onClose}
            disabled={submitting}
          >
            取消
          </ActionButton>
          <ActionButton
            size="md"
            onClick={onConfirm}
            disabled={submitting}
          >
            {submitting
              ? "处理中…"
              : `${isMark ? "确认标记" : "确认取消"} ${targets.length} 张`}
          </ActionButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-[8px] border border-border bg-surface-raised px-4 py-3">
          <div className="min-w-0">
            <b className="block text-[14px] leading-5 font-semibold text-foreground">
              本次变更 {targets.length} 张财务订单
            </b>
            <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
              {skippedCount > 0
                ? `另有 ${skippedCount} 张${isMark ? "已标记" : "未标记"}，无需重复处理`
                : "确认后立即生效"}
            </span>
          </div>
          <div className="shrink-0 text-right">
            <span className="block text-[12px] leading-[18px] text-muted-foreground">
              {isMark ? "新增垫付补贴" : "调减垫付补贴"}
            </span>
            <span className="mt-0.5 block text-[18px] leading-6 font-bold whitespace-nowrap text-primary-text tabular-nums">
              {isMark ? "+" : "−"}
              {formatAmount(delta)} 积分
            </span>
          </div>
        </div>

        <div className="overflow-hidden rounded-[8px] border border-border">
          <div className="max-h-[300px] divide-y divide-divider-soft overflow-y-auto">
            {targets.map((item) => {
              const amount = isMark
                ? item.advance_subsidy_if_marked
                : item.advance_subsidy_amount;
              const formula = item.disbursed
                ? `放款商贷 ${formatWanFromYuan(item.advance_subsidy_base)} × ${formatRate(advanceRate)}‰（积分比例） · ${
                    isMark ? "未标记 → 垫付补贴" : "已标记 → 未标记"
                  }`
                : `待放款 · 放款后按放款商贷额重算（签单商贷 ${formatWanFromYuan(item.advance_subsidy_base)}）`;
              return (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 bg-card px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[13px] leading-[18px] font-bold text-foreground">
                      {item.finance_no}
                    </div>
                    <div className="mt-0.5 text-[12px] leading-[18px] text-muted-foreground">
                      {item.client_name ?? "未填写客户"} · 销售 {item.sales_name ?? "—"} ·{" "}
                      {formula}
                    </div>
                  </div>
                  <span className="shrink-0 text-[13px] leading-[18px] font-bold whitespace-nowrap text-foreground tabular-nums">
                    {item.disbursed ? "" : "预估 "}
                    {isMark ? "+" : "−"}
                    {formatAmount(amount)} 积分
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-[8px] border border-border bg-surface-raised px-4 py-3 text-[12px] leading-[18px] text-muted-foreground">
          <Info
            aria-hidden="true"
            className="mt-[2px] size-4 shrink-0 text-primary-text"
          />
          <p className="m-0">
            <b className="font-semibold text-foreground">生效口径：</b>
            垫付补贴 = 当前基数 × {formatRate(advanceRate)}‰（配置项），随销售政策一起发放、
            <b className="font-semibold text-foreground">不计入绩效内佣</b>
            ；标记或取消后，员工应付合计与员工付款到期日（按全局垫付 / 非垫付天数配置）按订单同步重算，
            银行应收不受影响。本操作仅变更所选订单，不影响其他订单。
            {targets.some((item) => !item.disbursed)
              ? " 含待放款订单：补贴按签单商贷额预估，放款后按放款商贷额重算。"
              : ""}
          </p>
        </div>
      </div>
    </FinanceModal>
  );
}
