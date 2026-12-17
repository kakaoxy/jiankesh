"use client";

import Link from "next/link";
import { ArrowRight, Clock3, Landmark, TriangleAlert, Users } from "lucide-react";

import {
  FinanceBanner,
  FinanceKpiCard,
  FinanceMeter,
  FINANCE_TEXT_LINK_CLASS,
} from "@/components/custom/finance/finance-ui";
import type { FinanceOrderStats } from "@/lib/api/finance";
import { formatAmount } from "@/lib/finance/format";

export function OrdersKpi({ stats }: { stats: FinanceOrderStats }) {
  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label="财务概览"
        className="grid grid-cols-1 gap-4 min-[641px]:grid-cols-2 min-[1380px]:grid-cols-4"
      >
        <FinanceKpiCard
          label="对银行应收 · 已确定"
          icon={<Landmark />}
          value={formatAmount(stats.bank_total)}
          unit="积分"
          footer={
            <>
              <FinanceMeter value={stats.bank_paid_pct} label="对银行应收已收占比" />
              <span className="sr-only">已收占比 {stats.bank_paid_pct}%</span>
              <div className="flex flex-col gap-1 text-[13px] leading-[18px] text-muted-foreground">
                <span>
                  已收 <b className="font-semibold text-foreground tabular-nums">{formatAmount(stats.bank_paid)}</b> 积分
                </span>
                <span>
                  未结 <b className="font-semibold text-foreground tabular-nums">{formatAmount(stats.bank_out)}</b> 积分
                </span>
              </div>
            </>
          }
        />
        <FinanceKpiCard
          label="对员工应付 · 含垫付补贴"
          icon={<Users />}
          tone="red"
          value={formatAmount(stats.pay_total)}
          unit="积分"
          footer={
            <>
              <FinanceMeter value={stats.pay_paid_pct} label="对员工应付已付占比" />
              <span className="sr-only">已付占比 {stats.pay_paid_pct}%</span>
              <div className="flex flex-col gap-1 text-[13px] leading-[18px] text-muted-foreground">
                <span>
                  已付 <b className="font-semibold text-foreground tabular-nums">{formatAmount(stats.pay_paid)}</b> 积分
                </span>
                <span>
                  未付 <b className="font-semibold text-foreground tabular-nums">{formatAmount(stats.pay_out)}</b> 积分
                </span>
              </div>
            </>
          }
        />
        <FinanceKpiCard
          label="到期提醒"
          icon={<TriangleAlert />}
          tone="amber"
          value={stats.reminder_count}
          unit="笔"
          footer={
            <>
              <div className="text-[13px] leading-[18px] text-muted-foreground">
                <b className="font-semibold text-foreground tabular-nums">{stats.overdue_count} 笔</b>已逾期 ·{" "}
                <b className="font-semibold text-foreground tabular-nums">{stats.soon_count} 笔</b> 7 天内到期
              </div>
              <Link href="/finance/reminders" className={FINANCE_TEXT_LINK_CLASS}>
                查看到期提醒
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </>
          }
        />
        <FinanceKpiCard
          label="待放款订单"
          icon={<Clock3 />}
          value={stats.pending_count}
          unit="笔"
          footer={
            <>
              <div className="text-[13px] leading-[18px] text-muted-foreground">
                签单预估应收{" "}
                <b className="font-semibold text-foreground tabular-nums">
                  {formatAmount(stats.pending_receivable_total)}
                </b>{" "}
                积分
              </div>
              <div className="text-[12px] leading-[18px] text-muted-foreground">
                放款登记后确定应收并重算应付
              </div>
            </>
          }
        />
      </section>

      {stats.reminder_count > 0 ? (
        <FinanceBanner
          icon={<TriangleAlert />}
          action={
            <Link href="/finance/reminders" className={FINANCE_TEXT_LINK_CLASS}>
              查看到期提醒
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          }
        >
          有 <b className="font-bold text-primary-text tabular-nums">{stats.reminder_count} 笔</b> 到期提醒待处理
          {stats.overdue_count > 0 ? (
            <>
              ，其中 <b className="font-bold text-primary-text tabular-nums">{stats.overdue_count} 笔</b> 已逾期；最早一笔已逾期{" "}
              {stats.oldest_overdue_days} 天
            </>
          ) : null}
          。
        </FinanceBanner>
      ) : null}
    </div>
  );
}
