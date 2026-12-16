"use client";

import * as React from "react";
import { Lock } from "lucide-react";

import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import type { FinanceOrderDetailResponse, FinanceOrderExcerpt } from "@/lib/api/finance";
import { formatAmount, formatRate } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import { CARD_PAD_CLASS } from "./shared";

function money(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return `¥${formatAmount(value)}`;
}

function text(value: string | null | undefined): string {
  return value && value.trim() ? value : "—";
}

function followUpText(excerpt: FinanceOrderExcerpt): string {
  const names = [excerpt.follow_up_name, excerpt.receiver_name]
    .map((name) => (name ?? "").trim())
    .filter(Boolean);
  return names.length > 0 ? names.join(" / ") : "—";
}

function supervisionText(excerpt: FinanceOrderExcerpt): string {
  const parts = [excerpt.supervision, excerpt.supervision_agency_name]
    .map((value) => (value ?? "").trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function salesAllocationText(excerpt: FinanceOrderExcerpt, fallbackName: string): string {
  const salesName = (excerpt.sales_name || fallbackName || "").trim();
  if (!salesName) return "—";
  const primaryPct = formatRate(excerpt.primary_contribution_percent) || "—";
  const primary = `报单人 ${salesName} ${primaryPct}%`;
  const secondaryName = (excerpt.secondary_sales_name || "").trim();
  if (!secondaryName) return primary;
  const secondaryPct = formatRate(excerpt.secondary_sales_contribution_percent) || "—";
  return `${primary} · 协作销售人 ${secondaryName} ${secondaryPct}%`;
}

function ExcerptField({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[12px] leading-[18px] text-muted-foreground">{label}</dt>
      <dd className="mt-1 mb-0 text-[13px] leading-5 font-semibold break-words text-foreground tabular-nums">
        {children}
      </dd>
    </div>
  );
}

export function ExcerptCard({
  detail,
}: {
  detail: FinanceOrderDetailResponse;
}) {
  const { excerpt } = detail;
  return (
    <section
      className={cn(FINANCE_CARD_CLASS, CARD_PAD_CLASS)}
      aria-labelledby="finance-excerpt-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="finance-excerpt-title"
            className="m-0 text-[16px] leading-6 font-bold text-foreground"
          >
            按揭订单摘录
          </h2>
          <p className="mt-1 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            只读带入，用于核对签单与放款信息 · 来自按揭订单 {detail.order_no}
          </p>
        </div>
        <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface px-2.5 text-[12px] leading-4 font-medium text-muted-foreground">
          <Lock aria-hidden="true" className="size-3.5" />
          只读来源：按揭订单
        </span>
      </div>

      <dl className="mt-4 mb-0 grid grid-cols-1 gap-x-6 gap-y-4 min-[641px]:grid-cols-2 min-[1101px]:grid-cols-3">
        <ExcerptField label="合同价">{money(excerpt.contract_amount)}</ExcerptField>
        <ExcerptField label="贷款方式">{text(excerpt.loan_method)}</ExcerptField>
        <ExcerptField label="签单贷款总额">{money(excerpt.loan_amount)}</ExcerptField>
        <ExcerptField label="签单商贷">{money(excerpt.commercial_loan_amount)}</ExcerptField>
        <ExcerptField label="签单公积金">{money(excerpt.fund_loan_amount)}</ExcerptField>
        <ExcerptField
          label="物业地址"
          className="min-[641px]:col-span-2"
        >
          {text(excerpt.property_address)}
        </ExcerptField>
        <ExcerptField label="信贷员">{text(excerpt.officer_name)}</ExcerptField>
        <ExcerptField label="跟单人/接待人">{followUpText(excerpt)}</ExcerptField>
        <ExcerptField label="监管情况">{supervisionText(excerpt)}</ExcerptField>
        <ExcerptField label="销售人分配">
          {salesAllocationText(excerpt, detail.sales_name ?? "")}
        </ExcerptField>
        <ExcerptField label="影响范围">仅销售人绩效提成基数</ExcerptField>
        <ExcerptField label="锁定规则">
          {excerpt.contribution_locked ? "已锁定" : "锁定后不可修改"}
        </ExcerptField>
      </dl>
    </section>
  );
}
