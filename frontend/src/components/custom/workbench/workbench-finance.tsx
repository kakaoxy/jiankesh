"use client";

import type { ReactNode } from "react";
import { Info } from "lucide-react";

import { formatAmount } from "@/lib/finance/format";
import type { WorkbenchFinanceResponse } from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import { ratioPercentText } from "@/lib/workbench-format";
import {
  Badge,
  CARD_CLASS,
  ErrorBlock,
  INFO_STRIP_CLASS,
  Meter,
} from "@/components/custom/workbench/workbench-shared";
import { FinanceViewSkeleton } from "@/components/custom/workbench/workbench-skeletons";
import {
  CompanyAdvanceCard,
  MonthlyAdvanceCard,
} from "@/components/custom/workbench/workbench-finance-cards";
import {
  PayableTable,
  ReceivableTable,
} from "@/components/custom/workbench/workbench-finance-tables";

type FinanceViewProps = {
  finance: WorkbenchFinanceResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
};

function KpiCard({
  label,
  badge,
  value,
  meterValue,
  meterLabel,
  foot,
}: {
  label: string;
  badge: string;
  value: string;
  meterValue: number;
  meterLabel: string;
  foot: ReactNode;
}) {
  return (
    <article
      className={cn(
        CARD_CLASS,
        "flex flex-col gap-1.5 px-[22px] pt-[19px] pb-[18px] max-[960px]:px-[18px] max-[960px]:py-4",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] leading-[19px] font-medium text-muted-foreground">
          {label}
        </span>
        <Badge tone="grey">{badge}</Badge>
      </div>
      <div className="flex flex-wrap items-baseline gap-1.5 font-mono text-[32px] leading-10 font-bold tracking-[-0.035em] whitespace-nowrap tabular-nums text-foreground">
        <span>{value}</span>
        <span className="font-sans text-[13px] leading-[18px] font-medium tracking-normal text-muted-foreground">
          积分
        </span>
      </div>
      <Meter value={meterValue} label={meterLabel} className="mt-1 h-1" />
      <div className="flex flex-wrap items-center gap-x-[7px] text-[12px] leading-[18px] text-muted-foreground">
        {foot}
      </div>
    </article>
  );
}

export function WorkbenchFinanceView({
  finance,
  loading,
  error,
  onRetry,
}: FinanceViewProps) {
  if (loading) return <FinanceViewSkeleton />;

  if (error || !finance) {
    return (
      <ErrorBlock
        title="财务数据加载失败"
        message={error ?? "财务数据加载失败，请稍后重试。"}
        onRetry={onRetry}
      />
    );
  }

  const { receivable, payable, company_advance } = finance.summary;
  const advanceShare = ratioPercentText(company_advance.amount, payable.total);

  return (
    <div className="flex flex-col gap-[18px]">
      <section
        aria-label="财务摘要"
        className="grid grid-cols-1 gap-4 min-[641px]:grid-cols-2 min-[961px]:grid-cols-3"
      >
        <KpiCard
          label="对银行应收"
          badge="已放款口径"
          value={formatAmount(receivable.total)}
          meterValue={Number(receivable.paid_pct)}
          meterLabel={`对银行应收收款进度 ${receivable.paid_pct}%`}
          foot={
            <>
              <span>
                已收{" "}
                <b className="font-semibold tabular-nums text-foreground">
                  {formatAmount(receivable.paid)}
                </b>
              </span>
              <span aria-hidden="true" className="text-border-hover">
                ·
              </span>
              <span>
                未收{" "}
                <b className="font-semibold tabular-nums text-primary-text">
                  {formatAmount(receivable.outstanding)}
                </b>
              </span>
            </>
          }
        />
        <KpiCard
          label="对员工应付"
          badge="含垫付补贴"
          value={formatAmount(payable.total)}
          meterValue={Number(payable.paid_pct)}
          meterLabel={`对员工应付付款进度 ${payable.paid_pct}%`}
          foot={
            <>
              <span>
                已付{" "}
                <b className="font-semibold tabular-nums text-foreground">
                  {formatAmount(payable.paid)}
                </b>
              </span>
              <span aria-hidden="true" className="text-border-hover">
                ·
              </span>
              <span>
                未付{" "}
                <b className="font-semibold tabular-nums text-primary-text">
                  {formatAmount(payable.outstanding)}
                </b>
              </span>
            </>
          }
        />
        <KpiCard
          label="公司垫款"
          badge="银行未结清"
          value={formatAmount(company_advance.amount)}
          meterValue={Number(advanceShare)}
          meterLabel={`公司垫款占员工应付 ${advanceShare}%`}
          foot={
            <>
              <span>
                已结算员工{" "}
                <b className="font-semibold tabular-nums text-foreground">
                  {company_advance.order_count} 单
                </b>
              </span>
              <span aria-hidden="true" className="text-border-hover">
                ·
              </span>
              <span>
                涉及{" "}
                <b className="font-semibold tabular-nums text-foreground">
                  {company_advance.people_count} 人
                </b>
              </span>
              <span aria-hidden="true" className="text-border-hover">
                ·
              </span>
              <span>占应付 {advanceShare}%</span>
            </>
          }
        />
      </section>

      <div className={INFO_STRIP_CLASS}>
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary-text" />
        <div>
          <b className="font-semibold text-foreground">积分口径</b>：1 元 = 1 积分。财务摘要只统计所选月已放款财务订单；
          <b className="font-semibold text-foreground">公司垫款</b>
          是银行未结清但已结算给员工的金额，员工垫付补贴已含在员工应付中，不重复加总，不计入绩效内佣。
        </div>
      </div>

      <div className="grid items-stretch gap-4 min-[1181px]:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.82fr)]">
        <MonthlyAdvanceCard finance={finance} />
        <CompanyAdvanceCard finance={finance} />
      </div>

      <ReceivableTable finance={finance} />
      <PayableTable finance={finance} />
    </div>
  );
}
