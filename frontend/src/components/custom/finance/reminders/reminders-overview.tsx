import type { FinanceReminderStats } from "@/lib/api/finance";
import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import { formatAmount, formatShortDate } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

function soonNote(days: number | null): string | null {
  if (days === null) return null;
  return days === 0 ? "今天到期" : `剩 ${days} 天`;
}

/** 概览三卡：待处理提醒 / 已逾期 / 7 天内到期（口径全部来自后端 stats）。 */
export function ReminderOverview({ stats }: { stats: FinanceReminderStats }) {
  const overdueSub =
    stats.overdue_count > 0 && stats.overdue_earliest_due && stats.overdue_earliest_days !== null
      ? `最早到期 ${formatShortDate(stats.overdue_earliest_due)}，已逾期 ${stats.overdue_earliest_days} 天`
      : "暂无逾期";

  const nearestSoonNote = soonNote(stats.soon_nearest_days);
  const soonSub =
    stats.soon_count > 0 && stats.soon_nearest_due && nearestSoonNote
      ? `最近到期 ${formatShortDate(stats.soon_nearest_due)} · ${nearestSoonNote}`
      : "暂无临期";

  return (
    <section
      aria-label="提醒概览"
      className="grid grid-cols-1 gap-4 min-[721px]:grid-cols-3 min-[1101px]:grid-cols-1 min-[1350px]:grid-cols-3"
    >
      <article className={cn(FINANCE_CARD_CLASS, "flex min-w-0 flex-col gap-[3px] px-[18px] py-4")}>
        <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
          待处理提醒
        </span>
        <span className="flex flex-wrap items-baseline gap-x-1 text-[24px] leading-8 font-bold tracking-[-0.01em] tabular-nums text-foreground">
          <span className="whitespace-nowrap">{stats.total_count}</span>
          <small className="whitespace-nowrap text-[14px] leading-5 font-medium tracking-normal text-muted-foreground">
            笔
          </small>
        </span>
        <span className="text-[12px] leading-[18px] text-muted-foreground">
          员工应付 {stats.payable_count} 笔 · 银行应收 {stats.receivable_count} 笔
        </span>
      </article>

      <article className={cn(FINANCE_CARD_CLASS, "flex min-w-0 flex-col gap-[3px] px-[18px] py-4")}>
        <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
          已逾期 · {stats.overdue_count} 笔
        </span>
        <span className="flex flex-wrap items-baseline gap-x-1 text-[24px] leading-8 font-bold tracking-[-0.01em] tabular-nums text-primary-text">
          <span className="whitespace-nowrap">{formatAmount(stats.overdue_amount)}</span>
          <small className="whitespace-nowrap text-[14px] leading-5 font-medium tracking-normal text-muted-foreground">
            积分
          </small>
        </span>
        <span className="text-[12px] leading-[18px] text-muted-foreground">{overdueSub}</span>
      </article>

      <article className={cn(FINANCE_CARD_CLASS, "flex min-w-0 flex-col gap-[3px] px-[18px] py-4")}>
        <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
          7 天内到期 · {stats.soon_count} 笔
        </span>
        <span className="flex flex-wrap items-baseline gap-x-1 text-[24px] leading-8 font-bold tracking-[-0.01em] tabular-nums text-foreground">
          <span className="whitespace-nowrap">{formatAmount(stats.soon_amount)}</span>
          <small className="whitespace-nowrap text-[14px] leading-5 font-medium tracking-normal text-muted-foreground">
            积分
          </small>
        </span>
        <span className="text-[12px] leading-[18px] text-muted-foreground">{soonSub}</span>
      </article>
    </section>
  );
}
