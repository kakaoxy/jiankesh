"use client";

import type { ReactNode } from "react";
import { AlertCircle, Inbox, Lock } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { formatShortDate } from "@/lib/finance/format";
import { formatWanFromYuan } from "@/lib/money-display";
import type { WorkbenchPeriodStat, WorkbenchSigningResponse } from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import { isZeroAmount, weekdayLabel } from "@/lib/workbench-format";

/* ---------- 卡片与文字 ---------- */

export const CARD_CLASS = "min-w-0 rounded-[12px] border border-border bg-card shadow-subtle";
export const CARD_PAD_CLASS = "px-6 py-[22px] max-[640px]:px-[18px]";
export const CARD_TITLE_CLASS =
  "m-0 text-[18px] leading-7 font-semibold tracking-[-0.005em] text-foreground";
export const CARD_SUB_CLASS = "mt-[3px] mb-0 text-[13px] leading-5 text-muted-foreground";
export const CARD_FOOT_CLASS =
  "border-t border-divider-soft px-6 py-3 text-[12px] leading-[18px] text-muted-foreground max-[640px]:px-[18px]";
export const INLINE_LINK_CLASS =
  "inline-flex min-h-8 items-center gap-1 rounded-[4px] text-[13px] leading-[18px] font-semibold whitespace-nowrap text-primary-text underline-offset-[3px] hover:text-primary-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";
export const INFO_STRIP_CLASS =
  "flex items-start gap-2.5 rounded-[8px] border border-border bg-surface-group px-3.5 py-[11px] text-[13px] leading-5 text-muted-foreground";

export function CardTitle({
  id,
  children,
  small,
}: {
  id?: string;
  children: ReactNode;
  small?: ReactNode;
}) {
  return (
    <h2 id={id} className={CARD_TITLE_CLASS}>
      {children}
      {small ? (
        <small className="ml-2 text-[12px] leading-[18px] font-medium tracking-normal text-muted-foreground">
          {small}
        </small>
      ) : null}
    </h2>
  );
}

type BadgeTone = "grey" | "red" | "green" | "amber" | "blue";

const BADGE_TONE: Record<BadgeTone, string> = {
  grey: "bg-pill-grey text-pill-grey-ink",
  red: "bg-primary-soft text-primary-text",
  green: "bg-pill-green text-pill-green-ink",
  amber: "bg-pill-amber text-pill-amber-ink",
  blue: "bg-pill-blue text-pill-blue-ink",
};

export function Badge({
  tone = "grey",
  dot = false,
  children,
  className,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-[22px] items-center gap-[5px] rounded-full px-2 py-0.5 text-[12px] leading-4 font-semibold whitespace-nowrap",
        BADGE_TONE[tone],
        className,
      )}
    >
      {dot ? <span aria-hidden="true" className="size-[5px] shrink-0 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

export function ScopeBadge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-border bg-primary-soft px-2 py-1 text-[12px] leading-4 font-semibold whitespace-nowrap text-primary-text">
      <Lock aria-hidden="true" className="size-[13px] shrink-0" />
      {children}
    </span>
  );
}

export function InlineLinkButton({
  children,
  onClick,
  className,
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button type="button" onClick={onClick} className={cn(INLINE_LINK_CLASS, className)}>
      {children}
    </button>
  );
}

/* ---------- 分段控件 ---------- */

export type SegmentOption<T extends string> = {
  value: T;
  label: string;
  count?: number;
};

export function SegmentedControl<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
  disabled = false,
}: {
  ariaLabel: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap items-center gap-0.5 rounded-[8px] border border-border bg-surface p-[3px]"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-8 rounded-[6px] px-3 text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-50",
              active && "bg-card font-semibold text-foreground shadow-subtle",
            )}
          >
            {option.label}
            {option.count !== undefined ? (
              <span className="ml-[5px] font-mono text-[12px] font-medium text-muted-foreground">
                {option.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- 表格基础 ---------- */

export const TABLE_SCROLL_CLASS = "w-full overflow-x-auto max-[640px]:overflow-visible";
export const TABLE_740_CLASS =
  "w-full min-w-[740px] table-fixed border-separate border-spacing-0 text-left text-[14px] leading-5 max-[640px]:block max-[640px]:min-w-0";
export const TABLE_860_CLASS =
  "w-full min-w-[860px] table-fixed border-separate border-spacing-0 text-left text-[14px] leading-5 max-[640px]:block max-[640px]:min-w-0";
export const TABLE_HEAD_CLASS = "max-[640px]:hidden";
export const TABLE_BODY_CLASS = "max-[640px]:block";
export const TH_CLASS =
  "h-11 border-b border-border bg-surface-raised px-4 text-left align-middle text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground";
export const TH_RIGHT_CLASS = "text-right";
export const FIRST_CELL_PAD_CLASS = "pl-6 max-[640px]:pl-0";
export const LAST_CELL_PAD_CLASS = "pr-6 max-[640px]:pr-0";
export const ROW_TH_CLASS =
  "border-b border-divider-soft bg-card px-4 py-3 text-left align-middle text-[14px] leading-5 font-semibold text-foreground hover:bg-surface-hover max-[640px]:col-span-full max-[640px]:block max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0 max-[640px]:hover:bg-transparent";
export const ROW_TD_CLASS =
  "border-b border-divider-soft bg-card px-4 py-3 text-left align-middle text-[13px] leading-[18px] text-foreground hover:bg-surface-hover max-[640px]:flex max-[640px]:flex-col max-[640px]:items-start max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0 max-[640px]:text-left max-[640px]:hover:bg-transparent";
export const ROW_TH_DENSE_CLASS =
  "border-b border-divider-soft bg-card px-4 py-[9px] text-left align-middle text-[14px] leading-5 font-semibold text-foreground hover:bg-surface-hover max-[640px]:col-span-full max-[640px]:block max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0 max-[640px]:hover:bg-transparent";
export const ROW_TD_DENSE_CLASS =
  "border-b border-divider-soft bg-card px-4 py-[9px] text-left align-middle text-[13px] leading-[18px] text-foreground hover:bg-surface-hover max-[640px]:flex max-[640px]:flex-col max-[640px]:items-start max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0 max-[640px]:text-left max-[640px]:hover:bg-transparent";
export const GROUP_TH_CLASS =
  "border-b border-border bg-surface-group px-4 py-2.5 text-left align-middle text-[14px] leading-5 font-semibold text-foreground max-[640px]:col-span-full max-[640px]:block max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0";
export const GROUP_TD_CLASS =
  "border-b border-border bg-surface-group px-4 py-2.5 text-left align-middle text-[13px] leading-[18px] text-foreground max-[640px]:flex max-[640px]:flex-col max-[640px]:items-start max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0";
export const FOOT_CELL_CLASS =
  "border-t border-border bg-surface-group px-4 py-[13px] text-left align-middle text-[14px] font-semibold text-foreground max-[640px]:block max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0";
export const FOOT_CELL_DENSE_CLASS =
  "border-t border-border bg-surface-group px-4 py-[11px] text-left align-middle text-[14px] font-semibold text-foreground max-[640px]:block max-[640px]:border-0 max-[640px]:bg-transparent max-[640px]:p-0";
const ROW_GRID_BASE =
  "max-[640px]:grid max-[640px]:gap-x-2.5 max-[640px]:gap-y-[9px] max-[640px]:border-b max-[640px]:border-divider-soft max-[640px]:bg-card max-[640px]:px-4 max-[640px]:py-3";
export const ROW_GRID_3_CLASS = `${ROW_GRID_BASE} max-[640px]:grid-cols-3`;
export const ROW_GRID_2_CLASS = `${ROW_GRID_BASE} max-[640px]:grid-cols-2`;
const FOOT_GRID_BASE =
  "max-[640px]:grid max-[640px]:gap-x-2.5 max-[640px]:gap-y-[9px] max-[640px]:border-t max-[640px]:border-b-0 max-[640px]:border-border max-[640px]:bg-surface-group max-[640px]:px-4 max-[640px]:py-3.5";
export const FOOT_GRID_3_CLASS = `${FOOT_GRID_BASE} max-[640px]:grid-cols-3`;
export const FOOT_GRID_2_CLASS = `${FOOT_GRID_BASE} max-[640px]:grid-cols-2`;
export const EMPTY_CELL_CLASS =
  "px-6 py-10 text-center text-[13px] leading-5 text-muted-foreground max-[640px]:col-span-full";

export function TableEmptyRow({ colSpan, message }: { colSpan: number; message: string }) {
  return (
    <tr className={ROW_GRID_3_CLASS}>
      <td colSpan={colSpan} className={EMPTY_CELL_CLASS}>
        {message}
      </td>
    </tr>
  );
}

export function MobileLabel({ children }: { children: ReactNode }) {
  return (
    <span className="hidden text-[12px] leading-4 font-medium text-muted-foreground max-[640px]:mb-0.5 max-[640px]:block">
      {children}
    </span>
  );
}

/* ---------- 数据小件 ---------- */

export function StatCell({
  stat,
  label,
  emphasis = false,
  className,
}: {
  stat: WorkbenchPeriodStat;
  label?: string;
  emphasis?: boolean;
  className?: string;
}) {
  const zero = stat.count === 0 && isZeroAmount(stat.amount);
  return (
    <div
      className={cn(
        "flex flex-col items-end gap-px whitespace-nowrap max-[640px]:items-start",
        className,
      )}
    >
      {label ? <MobileLabel>{label}</MobileLabel> : null}
      <span
        className={cn(
          "font-mono text-[14px] leading-5 tabular-nums",
          zero ? "font-medium text-muted-foreground" : "font-semibold text-foreground",
        )}
      >
        {stat.count} 单
      </span>
      <span
        className={cn(
          "font-mono text-[12px] leading-[17px] tabular-nums",
          zero
            ? "font-medium text-muted-foreground"
            : emphasis
              ? "font-semibold text-foreground"
              : "font-medium text-muted-foreground",
        )}
      >
        {formatWanFromYuan(stat.amount)}
      </span>
    </div>
  );
}

export function PersonCell({
  name,
  meta,
  className,
}: {
  name: string;
  meta?: ReactNode;
  className?: string;
}) {
  const initial = Array.from(name.trim())[0] ?? "—";
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <span
        aria-hidden="true"
        className="grid size-[30px] shrink-0 place-items-center rounded-full bg-surface text-[12px] leading-4 font-semibold text-foreground"
      >
        {initial}
      </span>
      <div className="min-w-0">
        <span className="block text-[14px] leading-5 font-semibold break-words text-foreground">
          {name}
        </span>
        {meta ? (
          <span className="mt-px block text-[12px] leading-[17px] break-words text-muted-foreground">
            {meta}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function Meter({
  value,
  label,
  className,
}: {
  value: number;
  label: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <progress
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      value={clamped}
      max={100}
      className={cn("finance-meter", className)}
    />
  );
}

export function EmptyBlock({ message, className }: { message: string; className?: string }) {
  return (
    <div
      className={cn(
        "flex min-h-[160px] flex-col items-center justify-center gap-2 px-6 py-8 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary-text"
      >
        <Inbox className="size-5" strokeWidth={1.5} />
      </span>
      <p className="m-0 text-[13px] leading-5 text-muted-foreground">{message}</p>
    </div>
  );
}

export function ErrorBlock({
  title = "加载失败",
  message,
  onRetry,
  className,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        CARD_CLASS,
        "flex flex-col items-center justify-center gap-2 px-6 py-14 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="mb-1 flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary-text"
      >
        <AlertCircle className="size-5" strokeWidth={1.5} />
      </span>
      <p className="m-0 text-[14px] font-bold text-foreground">{title}</p>
      <p className="m-0 max-w-[520px] text-[13px] leading-5 text-muted-foreground">{message}</p>
      {onRetry ? (
        <ActionButton variant="secondary" size="md" className="mt-2" onClick={onRetry}>
          重试
        </ActionButton>
      ) : null}
    </div>
  );
}

export function InlineError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-[8px] border border-border bg-surface-group px-4 py-3 text-[13px] leading-5"
    >
      <p className="m-0 text-muted-foreground">{message}</p>
      <ActionButton variant="secondary" size="sm" onClick={onRetry}>
        重试
      </ActionButton>
    </div>
  );
}

/* ---------- 周期带 ---------- */

export function PeriodBand({ signing }: { signing: WorkbenchSigningResponse }) {
  const current = signing.is_current_month;
  const labels = current ? ["今日签单", "本周累计", "本月累计"] : ["当日签单", "当周累计", "当月累计"];
  const foots = current
    ? ["今日新增 · 按签单日期归日", "本周一至统计日累计", "本月 1 日至统计日累计"]
    : ["当日新增 · 按签单日期归日", "统计日所在周一至统计日累计", "当月 1 日至统计日累计"];
  const { day, week, month } = signing.periods;
  const ranges = [
    `${formatShortDate(day.start)} ${weekdayLabel(day.start)}`.trim(),
    `${formatShortDate(week.start)} 至 ${formatShortDate(week.end)}`,
    `${formatShortDate(month.start)} 至 ${formatShortDate(month.end)}`,
  ];
  const stats = [signing.totals.day, signing.totals.week, signing.totals.month];
  return (
    <section
      aria-label="签单周期摘要"
      className={cn(CARD_CLASS, "grid overflow-hidden min-[961px]:grid-cols-3")}
    >
      {stats.map((stat, index) => (
        <div
          key={labels[index]}
          className={cn(
            "min-w-0 px-6 pt-[19px] pb-[18px] max-[960px]:px-[18px] max-[960px]:py-4",
            index > 0 &&
              "border-t border-border min-[961px]:border-t-0 min-[961px]:border-l",
          )}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[14px] leading-5 font-semibold whitespace-nowrap text-foreground">
              <span className="inline-grid size-[22px] place-items-center rounded-[6px] bg-surface font-mono text-[12px] leading-4 font-semibold text-muted-foreground">
                {String(index + 1).padStart(2, "0")}
              </span>
              {labels[index]}
            </span>
            <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
              {ranges[index]}
            </span>
          </div>
          <div className="flex flex-wrap items-end gap-6 max-[960px]:gap-3.5">
            <div className="min-w-0">
              <span className="mb-[3px] block text-[12px] leading-4 font-medium text-muted-foreground">
                单量
              </span>
              <span className="inline-flex items-baseline gap-[5px] font-mono text-[32px] leading-10 font-bold tracking-[-0.035em] whitespace-nowrap tabular-nums text-foreground">
                {stat.count}
                <span className="font-sans text-[13px] leading-[18px] font-medium tracking-normal text-muted-foreground">
                  单
                </span>
              </span>
            </div>
            <div className="min-w-0 border-l border-divider-soft pl-[22px] max-[960px]:pl-3.5">
              <span className="mb-[3px] block text-[12px] leading-4 font-medium text-muted-foreground">
                签单商贷额
              </span>
              <span className="inline-flex items-baseline gap-[5px] font-mono text-[32px] leading-10 font-bold tracking-[-0.035em] whitespace-nowrap tabular-nums text-foreground">
                {formatWanFromYuan(stat.amount, { unit: false })}
                <span className="font-sans text-[13px] leading-[18px] font-medium tracking-normal text-muted-foreground">
                  万
                </span>
              </span>
            </div>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[12px] leading-[18px] text-muted-foreground">
            {foots[index]}
          </div>
        </div>
      ))}
    </section>
  );
}
