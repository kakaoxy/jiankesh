"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Users } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FINANCE_CARD_CLASS,
  FinanceMeter,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import { canPay } from "@/components/custom/finance/order-shared";
import type { FinanceOrderDetailResponse, FinancePayableItem } from "@/lib/api/finance";
import { formatAmount, toAmountNumber } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import {
  CARD_PAD_CLASS,
  DUE_PILL_TONE,
  INLINE_LINK_CLASS,
} from "./shared";

type Props = {
  detail: FinanceOrderDetailResponse;
  busy: boolean;
  onOpenPayment: () => void;
  onViewRecords: () => void;
};

function formatDelta(delta: string | null): string {
  if (delta === null) return "0.00";
  const numeric = toAmountNumber(delta);
  if (numeric < 0) return `−${formatAmount(Math.abs(numeric))}`;
  if (numeric > 0) return `+${formatAmount(numeric)}`;
  return "0.00";
}

function PayableTag({ tag }: { tag: string }) {
  if (tag === "垫付政策") {
    return (
      <span className="text-[12px] leading-[18px] font-medium text-muted-foreground">{tag}</span>
    );
  }
  if (tag === "计入应付") {
    return (
      <span className="text-[12px] leading-[18px] font-medium text-muted-foreground">{tag}</span>
    );
  }
  if (tag === "不享受") {
    return (
      <span className="text-[12px] leading-[18px] font-medium text-muted-foreground/70">
        {tag}
      </span>
    );
  }
  return (
    <span className="inline-flex h-5 items-center rounded-full bg-pill-grey px-2 text-[12px] leading-none font-medium text-pill-grey-ink">
      {tag}
    </span>
  );
}

function tagFor(item: FinancePayableItem): string {
  return item.tag ?? (item.included ? "计入应付" : "不享受");
}

export function PayableCard({ detail, busy, onOpenPayment, onViewRecords }: Props) {
  const { payable } = detail;
  const payableCan = canPay(detail);
  const outNumber = toAmountNumber(payable.payable_out);
  const actionLabel = payableCan
    ? "登记付款"
    : detail.disbursed
      ? "应付已结清"
      : "待放款后登记";

  const hasEstimate =
    detail.disbursed &&
    payable.sign_estimate_total !== null &&
    payable.recalc_delta !== null;
  const recalcNote =
    payable.recalc_note ||
    "销售政策沿用签单快照，垫付补贴按放款商贷额计算；不计入绩效内佣。";

  let emptyText = "本单暂无应付构成明细";
  if (!detail.disbursed) emptyText = "待放款登记后按放款商贷额重算应付构成";
  else if (toAmountNumber(payable.payable_total) <= 0) emptyText = "本单无应付构成";

  return (
    <section
      className={cn(FINANCE_CARD_CLASS, CARD_PAD_CLASS, "flex min-w-0 flex-col")}
      aria-labelledby="finance-payable-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[8px] bg-primary-soft text-primary-text"
          >
            <Users className="size-4" />
          </span>
          <div className="min-w-0">
            <h2
              id="finance-payable-title"
              className="m-0 text-[16px] leading-6 font-bold text-foreground"
            >
              对员工应付 · 销售政策（积分）
            </h2>
            <p className="mt-0.5 mb-0 text-[12px] leading-[18px] break-words text-muted-foreground">
              {payable.sale_name} · {payable.policy_text || "销售政策待补充"}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <FinancePill tone={DUE_PILL_TONE[payable.due_state]}>
            {payable.due_label}
          </FinancePill>
          <ActionButton
            variant="secondary"
            size="md"
            onClick={onOpenPayment}
            disabled={busy || !payableCan}
          >
            <Plus aria-hidden="true" />
            {actionLabel}
          </ActionButton>
        </div>
      </div>

      <div className="mt-4">
        <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">未付员工应付</p>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
          <span
            className={cn(
              "text-[32px] leading-10 font-bold tracking-[-0.02em] tabular-nums",
              outNumber > 0 ? "text-primary-text" : "text-foreground",
            )}
          >
            {formatAmount(payable.payable_out)}
          </span>
          <span className="text-[14px] leading-5 font-medium text-muted-foreground">积分</span>
        </div>
        <p className="mt-1.5 mb-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-[18px] text-muted-foreground">
          <span>
            应付合计{" "}
            <b className="font-semibold text-foreground tabular-nums">
              {formatAmount(payable.payable_total)} 积分
            </b>
          </span>
          <span>
            已付{" "}
            <b className="font-semibold text-foreground tabular-nums">
              {formatAmount(payable.payable_paid)} 积分
            </b>
          </span>
          <span>
            已付 <b className="font-semibold text-foreground tabular-nums">{payable.paid_pct}%</b>
          </span>
        </p>
        <FinanceMeter value={payable.paid_pct} label="应付已付占比" className="mt-2.5" />
      </div>

      <div className="mt-5 rounded-[8px] border border-border bg-surface-raised px-4 py-3">
        {hasEstimate ? (
          <>
            <b className="block text-[13px] leading-[18px] font-bold text-foreground">
              签单预估 → 放款重算 + 垫付补贴
            </b>
            <p className="mt-1.5 mb-0 text-[13px] leading-[20px] font-medium break-words text-foreground tabular-nums">
              {formatAmount(payable.sign_estimate_total)} → {formatAmount(payable.policy_total)} +
              垫付 {formatAmount(payable.subsidy_amount)} ={" "}
              {formatAmount(payable.payable_total)} 积分
            </p>
            <p className="mt-1 mb-0 text-[12px] leading-[18px] font-semibold text-primary-text tabular-nums">
              重算 {formatDelta(payable.recalc_delta)} 积分 · 垫付 +
              {formatAmount(payable.subsidy_amount)} 积分
            </p>
            <p className="mt-1.5 mb-0 text-[12px] leading-[18px] break-words text-muted-foreground">
              {recalcNote}
            </p>
          </>
        ) : detail.disbursed ? (
          <>
            <b className="block text-[13px] leading-[18px] font-bold text-foreground">
              放款重算 + 垫付补贴
            </b>
            <p className="mt-1.5 mb-0 text-[13px] leading-[20px] font-medium break-words text-foreground tabular-nums">
              销售政策 {formatAmount(payable.policy_total)} + 垫付{" "}
              {formatAmount(payable.subsidy_amount)} = {formatAmount(payable.payable_total)} 积分
            </p>
            <p className="mt-1.5 mb-0 text-[12px] leading-[18px] break-words text-muted-foreground">
              {recalcNote}
            </p>
          </>
        ) : (
          <>
            <b className="block text-[13px] leading-[18px] font-bold text-foreground">
              签单预估 → 放款重算 + 垫付补贴
            </b>
            <p className="mt-1.5 mb-0 text-[13px] leading-[20px] break-words text-foreground">
              签单预估 {formatAmount(payable.policy_total)} 积分（待放款后按放款商贷额重算；垫付补贴按签单商贷额预估{" "}
              {formatAmount(payable.subsidy_amount)} 积分）
            </p>
          </>
        )}
      </div>

      <div className="mt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="m-0 text-[13px] leading-[18px] font-bold text-foreground">
            应付构成（只读）
          </h3>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            员工付款只冲减总额，不按政策项分配
          </span>
        </div>

        {payable.items.length > 0 ? (
          <ul className="m-0 mt-2 list-none divide-y divide-divider-soft border-y border-divider-soft p-0">
            {payable.items.map((item) => {
              const tag = tagFor(item);
              const muted = tag === "不享受";
              return (
                <li key={item.key} className="flex items-start justify-between gap-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        "text-[13px] leading-[18px] font-semibold",
                        muted ? "text-muted-foreground" : "text-foreground",
                      )}
                    >
                      {item.name}
                    </div>
                    <div className="mt-0.5 text-[12px] leading-[18px] break-words text-muted-foreground">
                      {item.formula || "—"}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                    <span
                      className={cn(
                        "text-[13px] leading-[18px] font-semibold whitespace-nowrap tabular-nums",
                        muted ? "text-muted-foreground" : "text-foreground",
                      )}
                    >
                      {formatAmount(item.amount)} 积分
                    </span>
                    <PayableTag tag={tag} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 mb-0 rounded-[8px] border border-dashed border-border bg-surface-raised px-4 py-3 text-[13px] leading-5 text-muted-foreground">
            {emptyText}
          </p>
        )}

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-[13px] leading-[18px] font-semibold text-foreground">
          <span>应付合计</span>
          <span className="font-mono tabular-nums">
            {formatAmount(payable.payable_total)} 积分
          </span>
        </div>
      </div>

      <p className="mt-3 mb-0 text-[12px] leading-[18px] text-muted-foreground">
        {outNumber > 0
          ? `已付 ${formatAmount(payable.payable_paid)} 积分，剩余未付 ${formatAmount(payable.payable_out)} 积分`
          : `已付 ${formatAmount(payable.payable_paid)} 积分，员工应付已全部付清`}
        ；员工付款只记应付/已付积分总额，不按政策项归集。
        <a
          href="#finance-records"
          onClick={(event) => {
            event.preventDefault();
            onViewRecords();
          }}
          className={cn(INLINE_LINK_CLASS, "ml-1")}
        >
          查看付款记录
        </a>
        <span aria-hidden="true" className="mx-1 text-muted-foreground">
          ·
        </span>
        <Link href="/finance/employee-settlements" className={INLINE_LINK_CLASS}>
          查看员工汇总
          <span aria-hidden="true">→</span>
        </Link>
      </p>
    </section>
  );
}
