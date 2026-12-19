"use client";

import { formatAmount } from "@/lib/finance/format";
import type { WorkbenchFinanceResponse } from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import {
  formatAmountCompact,
  maxAmountString,
  monthNumberLabel,
  percentOf,
  relativeBarHeight,
} from "@/lib/workbench-format";
import {
  Badge,
  CARD_CLASS,
  CARD_FOOT_CLASS,
  CARD_SUB_CLASS,
  CardTitle,
  Meter,
} from "@/components/custom/workbench/workbench-shared";

export function MonthlyAdvanceCard({ finance }: { finance: WorkbenchFinanceResponse }) {
  const items = finance.monthly_advances;
  const maxAmount = maxAmountString(items.map((item) => item.amount));
  const last = items[items.length - 1];
  const previous = items[items.length - 2];
  const ariaLabel = `近六个月公司垫款：${items
    .map(
      (item) =>
        `${monthNumberLabel(item.month)} ${formatAmount(item.amount)} 积分、${item.order_count} 单`,
    )
    .join("；")}`;
  const footParts: string[] = [];
  if (last) {
    footParts.push(
      `${monthNumberLabel(last.month)} ${last.order_count} 单、${formatAmount(last.amount)} 积分`,
    );
  }
  if (previous) {
    footParts.push(
      `${monthNumberLabel(previous.month)} ${previous.order_count} 单、${formatAmount(previous.amount)} 积分`,
    );
  }
  const foot = `${footParts.join("；")}。公司垫款按当前收付款状态回算，历史月不是月末快照。`;

  return (
    <section
      className={cn(CARD_CLASS, "flex min-w-0 flex-col")}
      aria-labelledby="monthly-advance-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5 max-[640px]:gap-2.5 max-[640px]:px-[18px]">
        <div>
          <CardTitle id="monthly-advance-title" small="公司垫款 · 积分">
            每月垫款情况
          </CardTitle>
          <p className={CARD_SUB_CLASS}>
            按签单日期归月；只统计已放款且银行应收未结清、已结算给员工的财务订单。
          </p>
        </div>
        <Badge tone="grey">近 6 个月</Badge>
      </div>
      <div
        role="img"
        aria-label={ariaLabel}
        className="flex h-[206px] items-end gap-3 px-6 pt-4 max-[640px]:gap-1.5 max-[640px]:px-3.5"
      >
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1;
          const height = relativeBarHeight(item.amount, maxAmount, 120);
          return (
            <div
              key={item.month}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
            >
              <span className="shrink-0 font-mono text-[12px] leading-4 font-semibold whitespace-nowrap text-foreground max-[640px]:max-w-full max-[640px]:text-center max-[640px]:break-all max-[640px]:whitespace-normal">
                {formatAmountCompact(item.amount)}
              </span>
              <span
                aria-hidden="true"
                style={{ height: `${height}px` }}
                className={cn(
                  "block w-[min(48px,58%)] shrink-0 rounded-t-[4px]",
                  isCurrent ? "bg-primary" : "bg-primary/60",
                )}
              />
              <span className="mt-0.5 shrink-0 text-[13px] leading-[18px] font-semibold text-foreground">
                {monthNumberLabel(item.month)}
              </span>
              <span className="shrink-0 text-[12px] leading-4 whitespace-nowrap text-muted-foreground">
                {item.order_count} 单
              </span>
            </div>
          );
        })}
      </div>
      <div className={cn(CARD_FOOT_CLASS, "mt-auto")}>{foot}</div>
    </section>
  );
}

export function CompanyAdvanceCard({ finance }: { finance: WorkbenchFinanceResponse }) {
  const detail = finance.company_advance;
  const monthName = finance.is_current_month ? "本月" : "当月";
  const maxAmount = maxAmountString(detail.groups.map((group) => group.amount));

  return (
    <aside
      className={cn(CARD_CLASS, "flex min-w-0 flex-col")}
      aria-labelledby="company-advance-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-[22px] max-[640px]:gap-2.5 max-[640px]:px-[18px]">
        <div>
          <CardTitle id="company-advance-title">公司垫付情况</CardTitle>
          <p className={CARD_SUB_CLASS}>{monthName}公司垫款 · 按报单人分组</p>
        </div>
        <Badge tone="red">{detail.order_count} 单</Badge>
      </div>
      <div className="px-6 pb-[18px] max-[640px]:px-[18px]">
        <div className="mt-[13px] flex items-baseline gap-[7px] font-mono text-[32px] leading-10 font-bold tracking-[-0.035em] tabular-nums text-foreground">
          {formatAmount(detail.amount)}
          <span className="font-sans text-[13px] leading-[18px] font-medium tracking-normal text-muted-foreground">
            积分
          </span>
        </div>
        <p className="mt-px mb-2.5 text-[13px] leading-5 text-muted-foreground">
          涉及 {detail.people_count} 人 · 按报单人分组
        </p>
        {detail.groups.length === 0 ? (
          <p className="m-0 text-[13px] leading-5 text-muted-foreground">所选月份暂无公司垫款</p>
        ) : (
          <div className="flex flex-col gap-2.5 border-t border-divider-soft pt-3">
            {detail.groups.map((group, index) => (
              <div
                key={`${group.group_id ?? "ungrouped"}-${index}`}
                className="grid grid-cols-[70px_minmax(0,1fr)] items-center gap-2.5 max-[640px]:grid-cols-[68px_minmax(0,1fr)] max-[640px]:gap-2"
              >
                <span className="min-w-0 text-[12px] leading-[18px] font-semibold break-words text-foreground">
                  {group.group_name}
                </span>
                <div className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2.5 text-[12px] leading-[17px] text-muted-foreground">
                    <span>{group.order_count} 单</span>
                    <b className="font-mono font-semibold tabular-nums text-foreground">
                      {formatAmount(group.amount)}
                    </b>
                  </div>
                  <Meter
                    value={percentOf(group.amount, maxAmount)}
                    label={`${group.group_name} 公司垫款相对最高分组`}
                    className="mt-1 h-[5px]"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={cn(CARD_FOOT_CLASS, "mt-auto")}>
        公司垫款 = 已放款订单中银行应收未结清且已结算给员工的金额；银行结清后移出。员工垫付补贴另含在员工应付中，不计入本项。
      </div>
    </aside>
  );
}
