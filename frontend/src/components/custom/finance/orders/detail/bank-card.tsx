"use client";

import * as React from "react";
import Link from "next/link";
import { Landmark, Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FINANCE_CARD_CLASS,
  FinanceMeter,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import { canReceive } from "@/components/custom/finance/order-shared";
import type { FinanceOrderDetailResponse } from "@/lib/api/finance";
import { formatAmount, toAmountNumber } from "@/lib/finance/format";
import { formatWanFromYuan } from "@/lib/money-display";
import { cn } from "@/lib/utils";

import {
  CARD_PAD_CLASS,
  DUE_PILL_TONE,
  INLINE_LINK_CLASS,
} from "./shared";

type Props = {
  detail: FinanceOrderDetailResponse;
  busy: boolean;
  onOpenReceipt: () => void;
  onViewRecords: () => void;
};

export function BankCard({ detail, busy, onOpenReceipt, onViewRecords }: Props) {
  const { bank } = detail;
  const receivableCan = canReceive(detail);
  const outNumber = toAmountNumber(bank.receivable_out);
  const actionLabel = receivableCan
    ? "单笔补录回款"
    : detail.disbursed
      ? "应收已结清"
      : "待放款后登记";

  let emptyText = "本单暂无应收结算项";
  if (!detail.disbursed) {
    emptyText = "待放款登记后按放款商贷额与政策快照确认应收";
  } else if (toAmountNumber(bank.receivable_total) <= 0) {
    emptyText = "本单无对银行应收";
  }

  const policyText =
    bank.policy_version_no !== null && bank.policy_version_no !== undefined
      ? `${bank.branch_name || detail.institution_name} · 版本 v${bank.policy_version_no}`
      : "政策快照待补充";
  const amountLabel = detail.disbursed ? "放款金额" : "签单金额";
  const amountText = `商贷 ${formatWanFromYuan(bank.commercial_amount)} · 公积金 ${formatWanFromYuan(bank.fund_amount)}`;
  const lastReceiptText = bank.last_receipt_date
    ? `${bank.last_receipt_date} · ${bank.last_receipt_channel || "—"} · ${formatAmount(bank.last_receipt_amount ?? "0")} 积分`
    : "暂无到账";

  return (
    <section
      className={cn(FINANCE_CARD_CLASS, CARD_PAD_CLASS, "flex min-w-0 flex-col")}
      aria-labelledby="finance-bank-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[8px] bg-pill-blue text-pill-blue-ink"
          >
            <Landmark className="size-4" />
          </span>
          <div className="min-w-0">
            <h2
              id="finance-bank-title"
              className="m-0 text-[16px] leading-6 font-bold text-foreground"
            >
              对银行应收（积分）
            </h2>
            <p className="mt-0.5 mb-0 text-[12px] leading-[18px] text-muted-foreground">
              {bank.branch_name || detail.institution_name} · 结算主体：机构
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <FinancePill tone={DUE_PILL_TONE[bank.due_state]}>{bank.due_label}</FinancePill>
          <ActionButton
            variant="secondary"
            size="md"
            onClick={onOpenReceipt}
            disabled={busy || !receivableCan}
          >
            <Plus aria-hidden="true" />
            {actionLabel}
          </ActionButton>
        </div>
      </div>

      <div className="mt-4">
        <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">未结应收</p>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
          <span
            className={cn(
              "text-[32px] leading-10 font-bold tracking-[-0.02em] tabular-nums",
              outNumber > 0 ? "text-primary-text" : "text-foreground",
            )}
          >
            {formatAmount(bank.receivable_out)}
          </span>
          <span className="text-[14px] leading-5 font-medium text-muted-foreground">积分</span>
        </div>
        <p className="mt-1.5 mb-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-[18px] text-muted-foreground">
          <span>
            应收合计{" "}
            <b className="font-semibold text-foreground tabular-nums">
              {formatAmount(bank.receivable_total)} 积分
            </b>
          </span>
          <span>
            已收{" "}
            <b className="font-semibold text-foreground tabular-nums">
              {formatAmount(bank.receivable_paid)} 积分
            </b>
          </span>
          <span>
            已收 <b className="font-semibold text-foreground tabular-nums">{bank.paid_pct}%</b>
          </span>
        </p>
        <FinanceMeter value={bank.paid_pct} label="应收已收占比" className="mt-2.5" />
      </div>

      <div className="mt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="m-0 text-[13px] leading-[18px] font-bold text-foreground">
            应收结算项
          </h3>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            放款后确定 · 按结算项整项结清
          </span>
        </div>

        {bank.items.length > 0 ? (
          <ul className="m-0 mt-2 list-none divide-y divide-divider-soft border-y border-divider-soft p-0">
            {bank.items.map((item) => (
              <li key={item.key} className="flex items-start justify-between gap-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] leading-[18px] font-semibold text-foreground">
                    {item.name}
                  </div>
                  <div className="mt-0.5 text-[12px] leading-[18px] break-words text-muted-foreground">
                    {item.formula || "—"}
                  </div>
                  <div className="mt-1 text-[12px] leading-[18px] text-muted-foreground tabular-nums">
                    已收 {formatAmount(item.paid)} 积分 · 未结{" "}
                    {formatAmount(item.outstanding)} 积分
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[13px] leading-[18px] font-semibold whitespace-nowrap text-foreground tabular-nums">
                    {formatAmount(item.total)} 积分
                  </div>
                  <div
                    className={cn(
                      "mt-1 text-[12px] leading-[18px] font-semibold whitespace-nowrap tabular-nums",
                      item.settled ? "text-pill-green-ink" : "text-primary-text",
                    )}
                  >
                    {item.settled ? "已结清" : `未结 ${formatAmount(item.outstanding)} 积分`}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 mb-0 rounded-[8px] border border-dashed border-border bg-surface-raised px-4 py-3 text-[13px] leading-5 text-muted-foreground">
            {emptyText}
          </p>
        )}

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-[13px] leading-[18px] font-semibold text-foreground">
          <span>应收合计</span>
          <span className="font-mono tabular-nums">
            {formatAmount(bank.receivable_total)} 积分
          </span>
        </div>
      </div>

      <p className="mt-3 mb-0 text-[12px] leading-[18px] text-muted-foreground">
        一条应收主记录下挂 {bank.items.length} 个结算项与 {bank.receipt_count} 笔到账记录；回款以银行对账单批量导入为主，本单支持单笔补录，所选结算项整项结清。
        <a
          href="#finance-records"
          onClick={(event) => {
            event.preventDefault();
            onViewRecords();
          }}
          className={cn(INLINE_LINK_CLASS, "ml-1")}
        >
          查看结算记录
        </a>
        <span aria-hidden="true" className="mx-1 text-muted-foreground">
          ·
        </span>
        <Link href="/finance/imports" className={INLINE_LINK_CLASS}>
          去批量导入回款
        </Link>
      </p>

      <div className="mt-4 rounded-[8px] border border-border bg-surface-raised px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <b className="text-[12px] leading-[18px] font-semibold text-foreground">计算快照</b>
          <span className="text-[12px] leading-4 text-muted-foreground">签单确认时锁定</span>
        </div>
        <dl className="mt-2 mb-0 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 text-[12px] leading-[18px]">
          <dt className="whitespace-nowrap text-muted-foreground">银行政策</dt>
          <dd className="m-0 text-right font-medium break-words text-foreground tabular-nums">
            {policyText}
          </dd>
          <dt className="whitespace-nowrap text-muted-foreground">
            {amountLabel}
            {!detail.disbursed ? (
              <span className="ml-1 text-[12px] text-muted-foreground">待放款</span>
            ) : null}
          </dt>
          <dd className="m-0 text-right font-medium break-words text-foreground tabular-nums">
            {amountText}
          </dd>
          <dt className="whitespace-nowrap text-muted-foreground">最近到账</dt>
          <dd className="m-0 text-right font-medium break-words text-foreground tabular-nums">
            {lastReceiptText}
          </dd>
        </dl>
      </div>
    </section>
  );
}
