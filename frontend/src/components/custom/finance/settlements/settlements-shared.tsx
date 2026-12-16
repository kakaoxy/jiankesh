"use client";

import * as React from "react";
import { Info, ReceiptText } from "lucide-react";

import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import type { FinanceDueState, FinanceGroupDueState } from "@/lib/api/finance";
import { cn } from "@/lib/utils";

/** D5：机构对账单 / 员工汇总等导出未定义列，仅提示待确认（不生成文件、不调导出接口）。 */
export const EXPORT_PENDING_MESSAGE =
  "导出列口径待确认，本期仅支持财务订单 21 列导出";

/**
 * KPI 栅格：≤640px 单列，其余两列；仅当主内容区足够宽（≥1380px 视口）时四列。
 * 设计稿在 1101px 即切四列，但 32px KPI 数字（DESIGN 固定档位）在真实金额
 * （如「287,950.00 积分」）下放不进 183px 卡片，会溢出卡片并撑出整页横向滚动，
 * 故四列断点后移到 1380px（1379px 及以下用两列，卡片内容宽 ≥ 338px）。
 */
export const KPI_GRID_CLASS =
  "grid grid-cols-1 gap-4 min-[641px]:grid-cols-2 min-[1380px]:grid-cols-4";

/** 链接形态的主按钮（与 ActionButton primary/lg 同款视觉）。 */
export const PRIMARY_ACTION_LINK_CLASS =
  "inline-flex h-10 items-center justify-center gap-[7px] rounded-[6px] bg-primary px-4 text-[14px] leading-5 font-semibold whitespace-nowrap text-primary-foreground transition-colors hover:bg-primary-strong active:bg-primary-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus [&_svg]:size-3.5 [&_svg]:shrink-0";

/** 汇总表（机构 / 员工）外框：保持最小宽度，窄屏在卡片内横向滚动。 */
export const SUMMARY_TABLE_WRAP_CLASS = "mt-3.5 overflow-x-auto";
export const SUMMARY_TABLE_CLASS =
  "w-full min-w-[860px] table-fixed border-collapse text-left text-[14px] leading-5";
export const SUMMARY_TH_CLASS =
  "h-11 border-b border-border bg-surface-raised px-3 text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground first:pl-6 last:pr-6";
export const SUMMARY_TD_CLASS =
  "border-b border-divider-soft px-3 py-[13px] align-middle text-[14px] leading-5 text-foreground first:pl-6 last:pr-6";
/** 合计行自带顶边线，最后一行数据不再重复画底线。 */
export const SUMMARY_TBODY_CLASS = "[&>tr:last-child>td]:border-b-0";
export const SUMMARY_TFOOT_TD_CLASS =
  "border-t border-border bg-surface-raised px-3 py-[13px] align-middle text-[14px] leading-5 font-semibold text-foreground first:pl-6 last:pr-6";

/** 明细内嵌表：订单明细列较多，允许在左栏内横向滚动。 */
export const INNER_TABLE_CLASS =
  "w-full min-w-[600px] table-fixed border-collapse text-left text-[14px] leading-5";
export const INNER_TH_CLASS =
  "h-[38px] border-b border-border bg-surface-raised px-3 py-2.5 text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground first:pl-3 last:pr-3";
export const INNER_TD_CLASS =
  "border-b border-divider-soft px-3 py-2.5 align-middle text-[14px] leading-5 text-foreground first:pl-3 last:pr-3";
export const INNER_TBODY_CLASS = "[&>tr:last-child>td]:border-b-0";

export const AMOUNT_CLASS =
  "font-mono font-semibold tracking-[-0.01em] whitespace-nowrap tabular-nums";
export const NUM_CLASS = "whitespace-nowrap tabular-nums";
export const SUB_CLASS = "text-[12px] leading-[17px] text-muted-foreground";

export const ORDER_LINK_CLASS =
  "inline-flex w-fit items-center gap-1.5 rounded-[4px] font-mono text-[13px] leading-[18px] font-semibold tracking-[-0.02em] text-foreground underline-offset-[3px] hover:text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";
export const ASIDE_LINK_CLASS =
  "inline-flex items-center gap-1 rounded-[4px] text-[13px] leading-[18px] font-semibold whitespace-nowrap text-primary-text underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";
export const ROW_ACTION_CLASS =
  "inline-flex items-center rounded-[4px] text-[13px] leading-[18px] font-semibold whitespace-nowrap text-primary-text underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";
export const INLINE_LINK_CLASS =
  "inline-flex min-h-7 items-center gap-1 rounded-[4px] text-[13px] leading-[18px] font-semibold whitespace-nowrap text-primary-text underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";

export const ASIDE_CLASS =
  "min-w-0 border-t border-divider-soft pt-4 min-[1101px]:border-t-0 min-[1101px]:border-l min-[1101px]:border-divider-soft min-[1101px]:pt-0 min-[1101px]:pl-5";
export const DETAIL_GRID_CLASS =
  "mt-[18px] grid grid-cols-1 gap-6 min-[1101px]:items-start";

const GROUP_DUE_TONE: Record<FinanceGroupDueState, string> = {
  over: "font-semibold text-danger-deep",
  soon: "font-medium text-pill-orange-ink",
  none: "text-muted-foreground",
};

/** over 红 / soon 橙 / settled 绿 / later、pending 中性。 */
const ORDER_DUE_TONE: Record<FinanceDueState, string> = {
  over: "font-semibold text-danger-deep",
  soon: "font-medium text-pill-orange-ink",
  settled: "font-medium text-pill-green-ink",
  later: "text-muted-foreground",
  pending: "text-muted-foreground",
};

export function KpiSub({ children }: { children: React.ReactNode }) {
  return <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">{children}</p>;
}

export function KpiStrong({ children }: { children: React.ReactNode }) {
  return <b className="font-semibold text-foreground tabular-nums">{children}</b>;
}

export function SectionCard({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <section className={cn(FINANCE_CARD_CLASS, className)}>{children}</section>;
}

/** 汇总卡片头部：标题 + 副标题（排序/口径）+ 右上选择提示。 */
export function SummaryPanel({
  titleId,
  title,
  subtitle,
  hint,
  children,
}: {
  titleId: string;
  title: string;
  subtitle: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={FINANCE_CARD_CLASS} aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <h2 id={titleId} className="m-0 text-[18px] leading-7 font-bold text-foreground">
            {title}
          </h2>
          <p className="mt-1 mb-0 text-[13px] leading-[18px] text-muted-foreground">{subtitle}</p>
        </div>
        {hint ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] leading-[18px] text-muted-foreground">{hint}</span>
          </div>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function DueDot() {
  return <span aria-hidden="true" className="size-[5px] shrink-0 rounded-full bg-current" />;
}

/** 汇总行「到期提醒」两行文案：主文案带状态圆点，副文案为后端派生口径。 */
export function GroupDueHint({
  dueState,
  main,
  sub,
}: {
  dueState: FinanceGroupDueState;
  main: string;
  sub: string;
}) {
  return (
    <div>
      <div
        className={cn(
          "flex items-center gap-[5px] text-[12px] leading-[18px] whitespace-nowrap",
          GROUP_DUE_TONE[dueState],
        )}
      >
        <DueDot />
        <span>{main}</span>
      </div>
      <span className="text-[12px] leading-[17px] text-muted-foreground">{sub}</span>
    </div>
  );
}

/** 明细行「到期」单行文案：颜色与后端到期状态一一对应。 */
export function OrderDueHint({ state, label }: { state: FinanceDueState; label: string }) {
  return (
    <div
      className={cn(
        "flex items-center gap-[5px] text-[12px] leading-[18px] whitespace-nowrap",
        ORDER_DUE_TONE[state],
      )}
    >
      <DueDot />
      <span>{label}</span>
    </div>
  );
}

/** 明细卡右侧三格合计（应收/应付合计、已收/已付、待收/未付余额）。 */
export function DetailMetrics({
  ariaLabel,
  items,
}: {
  ariaLabel: string;
  items: { label: string; value: string; red?: boolean }[];
}) {
  return (
    <div
      aria-label={ariaLabel}
      className="flex max-w-full flex-none flex-wrap overflow-hidden rounded-[8px] border border-border bg-surface-raised"
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-[126px] border-l border-border px-4 py-[9px] first:border-l-0">
          <span className="block text-[12px] leading-[17px] text-muted-foreground">{item.label}</span>
          <b
            className={cn(
              "mt-0.5 block font-mono text-[14px] leading-5 font-semibold whitespace-nowrap tabular-nums",
              item.red ? "text-primary-text" : "text-foreground",
            )}
          >
            {item.value} 积分
          </b>
        </div>
      ))}
    </div>
  );
}

/** 明细内嵌表空态（暂无已放款订单）。 */
export function InlineEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 rounded-[8px] border border-dashed border-border bg-surface-raised px-4 py-6 text-center text-[13px] leading-[18px] text-muted-foreground">
      {children}
    </p>
  );
}

/** 侧栏列表空态（暂无到账记录 / 尚无付款记录）。 */
export function MiniEmpty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-start gap-1 py-2 pb-1">
      <span
        aria-hidden="true"
        className="mb-0 grid size-[34px] place-items-center rounded-[12px] bg-surface text-muted-foreground"
      >
        <ReceiptText className="size-5" />
      </span>
      <b className="text-[13px] leading-[18px] font-semibold text-foreground">{title}</b>
      <span className="text-[12px] leading-[18px] text-muted-foreground">{hint}</span>
    </div>
  );
}

/** 明细卡右侧记录栏：标题 + 笔数 + 列表/空态 + 只读说明。 */
export function RecordListAside({
  title,
  countText,
  hasItems,
  emptyTitle,
  emptyHint,
  note,
  children,
}: {
  title: string;
  countText: string;
  hasItems: boolean;
  emptyTitle: string;
  emptyHint: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <aside className={ASIDE_CLASS} aria-label={title}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="m-0 text-[14px] leading-5 font-bold text-foreground">{title}</h3>
        <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
          {countText}
        </span>
      </div>
      {hasItems ? children : <MiniEmpty title={emptyTitle} hint={emptyHint} />}
      <p className="mt-3 mb-0 border-t border-border pt-2.5 text-[12px] leading-[18px] text-muted-foreground">
        {note}
      </p>
    </aside>
  );
}

/** 收起明细后的选择提示（role=status 供读屏播报）。 */
export function CollapsedHint({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-[12px] border border-border bg-surface-raised px-4 py-3 text-[13px] leading-[18px] text-muted-foreground"
    >
      <Info aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </div>
  );
}
