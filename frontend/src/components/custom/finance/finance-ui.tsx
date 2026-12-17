"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, Info } from "lucide-react";

import { OverlayPanel } from "@/components/custom/overlay-panel";
import { cn } from "@/lib/utils";

/** 财务模块共用输入控件样式（36px 高、语义 token；不要另起尺寸/颜色）。 */
export const FINANCE_INPUT_CLASS =
  "h-9 w-full min-w-0 rounded-[6px] border border-input bg-surface-input px-3 text-[13px] leading-[18px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary-focus focus:ring-2 focus:ring-primary-focus/20 disabled:cursor-not-allowed disabled:opacity-60";

export const FINANCE_SELECT_CLASS = cn(
  FINANCE_INPUT_CLASS,
  "cursor-pointer appearance-none pr-8",
);

export const FINANCE_TEXTAREA_CLASS =
  "min-h-[72px] w-full resize-y rounded-[6px] border border-input bg-surface-input px-3 py-2 text-[13px] leading-[18px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary-focus focus:ring-2 focus:ring-primary-focus/20";

export const FINANCE_CARD_CLASS =
  "rounded-[12px] border border-border bg-card shadow-subtle";

export const FINANCE_TABLE_WRAP_CLASS = "overflow-x-auto";

export const FINANCE_TABLE_CLASS = "w-full min-w-[860px] border-collapse text-left text-[13px]";

export const FINANCE_TH_CLASS =
  "border-b border-border bg-surface-raised px-4 py-3 text-[12px] leading-4 font-semibold whitespace-nowrap text-muted-foreground";

export const FINANCE_TD_CLASS =
  "border-b border-divider-soft px-4 py-3 align-middle text-[13px] leading-[18px] text-foreground";

export const FINANCE_TEXT_LINK_CLASS =
  "inline-flex items-center gap-1 rounded-[4px] text-[13px] leading-[18px] font-semibold text-primary-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";

export const FINANCE_LINK_BUTTON_PRIMARY =
  "inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[6px] bg-primary px-4 text-[14px] leading-5 font-semibold text-primary-foreground transition-colors hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";

export const FINANCE_LINK_BUTTON_SECONDARY =
  "inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[6px] border border-input bg-card px-4 text-[14px] leading-5 font-medium text-foreground transition-colors hover:border-border-hover hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";

export function FinancePageHeader({
  eyebrow,
  title,
  badge,
  description,
  actions,
  back,
  className,
}: {
  eyebrow: React.ReactNode;
  title: React.ReactNode;
  badge?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-start justify-between gap-6", className)}>
      <div className="min-w-0 flex-1 basis-[560px]">
        {back ? (
          <Link
            href={back.href}
            className="mb-3 inline-flex items-center gap-1 rounded-[4px] text-[13px] leading-[18px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            <span aria-hidden="true">←</span>
            {back.label}
          </Link>
        ) : null}
        <p className="mb-2 flex items-center gap-2 text-[12px] leading-4 font-semibold tracking-[0.12em] text-primary-text">
          {eyebrow}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="m-0 text-[24px] leading-8 font-bold tracking-[-0.01em] text-foreground">
            {title}
          </h1>
          {badge ? (
            <span className="inline-flex h-[22px] items-center rounded-full bg-surface px-2 text-[12px] leading-none font-medium text-muted-foreground">
              {badge}
            </span>
          ) : null}
        </div>
        {description ? (
          <p className="mt-2 mb-0 max-w-[780px] text-[14px] leading-5 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 pt-2">{actions}</div>
      ) : null}
    </header>
  );
}

export type FinanceKpiTone = "default" | "red" | "amber" | "blue";

const KPI_ICON_TONE: Record<FinanceKpiTone, string> = {
  default: "bg-surface text-muted-foreground",
  red: "bg-primary-soft text-primary-text",
  amber: "bg-pill-amber text-pill-amber-ink",
  blue: "bg-pill-blue text-pill-blue-ink",
};

export function FinanceKpiCard({
  label,
  value,
  unit,
  icon,
  tone = "default",
  valueTone = "default",
  footer,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  unit?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: FinanceKpiTone;
  valueTone?: "default" | "red";
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <article
      className={cn(
        FINANCE_CARD_CLASS,
        "flex min-h-[142px] flex-col gap-2 px-[22px] py-5",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
          {label}
        </span>
        {icon ? (
          <span
            aria-hidden="true"
            className={cn(
              "grid size-[30px] shrink-0 place-items-center rounded-[8px] [&_svg]:size-4",
              KPI_ICON_TONE[tone],
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div
        className={cn(
          "flex flex-wrap items-baseline gap-x-1 text-[32px] leading-10 font-bold tracking-[-0.02em] tabular-nums",
          valueTone === "red" ? "text-primary-text" : "text-foreground",
        )}
      >
        <span className="whitespace-nowrap">{value}</span>
        {unit ? (
          <small className="whitespace-nowrap text-[14px] leading-5 font-medium tracking-normal text-muted-foreground">
            {unit}
          </small>
        ) : null}
      </div>
      {footer ? <div className="mt-auto flex flex-col gap-2">{footer}</div> : null}
    </article>
  );
}

export function FinanceMeter({
  value,
  label,
  className,
}: {
  value: number;
  label: string;
  className?: string;
}) {
  const width = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div
      role="progressbar"
      aria-label={`${label} ${width}%`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={width}
      className={cn("h-[6px] w-full overflow-hidden rounded-full bg-surface", className)}
    >
      <i
        className="block h-full rounded-full bg-primary/60"
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export type FinancePillTone =
  | "grey"
  | "blue"
  | "green"
  | "amber"
  | "red"
  | "orange"
  | "plum"
  | "primary";

const PILL_TONE: Record<FinancePillTone, string> = {
  grey: "bg-pill-grey text-pill-grey-ink",
  blue: "bg-pill-blue text-pill-blue-ink",
  green: "bg-pill-green text-pill-green-ink",
  amber: "bg-pill-amber text-pill-amber-ink",
  red: "bg-pill-red text-pill-red-ink",
  orange: "bg-pill-orange text-pill-orange-ink",
  plum: "bg-pill-plum text-pill-plum-ink",
  primary: "bg-primary-soft text-primary-text",
};

export function FinancePill({
  tone = "grey",
  children,
  className,
  title,
}: {
  tone?: FinancePillTone;
  children: React.ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[12px] leading-none font-semibold whitespace-nowrap",
        PILL_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function FinanceDrawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  submitting = false,
  layer = "base",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  submitting?: boolean;
  layer?: "base" | "top";
}) {
  return (
    <OverlayPanel
      open={open}
      onOpenChange={onOpenChange}
      variant="drawer"
      title={title}
      description={description}
      footer={footer}
      submitting={submitting}
      layer={layer}
    >
      <div className="flex flex-col gap-4">{children}</div>
    </OverlayPanel>
  );
}

export function FinanceModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  widthClassName = "w-[min(620px,calc(100vw-32px))]",
  submitting = false,
  layer = "base",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  widthClassName?: string;
  submitting?: boolean;
  layer?: "base" | "top";
}) {
  return (
    <OverlayPanel
      open={open}
      onOpenChange={onOpenChange}
      variant="modal"
      title={title}
      description={description}
      footer={footer}
      widthClassName={widthClassName}
      submitting={submitting}
      layer={layer}
      showClose
    >
      {children}
    </OverlayPanel>
  );
}

/** 原生 select + 右侧 chevron，保持设计稿筛选控件样式。 */
export function FinanceSelect({
  value,
  onChange,
  options,
  ariaLabel,
  className,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <select
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(FINANCE_SELECT_CLASS, "min-w-[132px]")}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  );
}

/** 同设计稿的提示条（逾期提醒/成功/说明）。 */
export function FinanceBanner({
  tone = "primary",
  icon,
  children,
  action,
  role = "status",
}: {
  tone?: "primary" | "green" | "amber" | "neutral";
  icon?: React.ReactNode;
  children: React.ReactNode;
  action?: React.ReactNode;
  role?: "status" | "alert";
}) {
  const toneClass =
    tone === "green"
      ? "border-pill-green-ink/20 bg-pill-green text-pill-green-ink"
      : tone === "amber"
        ? "border-pill-amber-ink/25 bg-pill-amber text-pill-amber-ink"
        : tone === "neutral"
          ? "border-border bg-surface-raised text-muted-foreground"
          : "border-primary-border bg-primary-soft text-foreground";
  return (
    <div
      role={role}
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-[12px] border px-4 py-3",
        toneClass,
      )}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-[8px] border border-current/20 bg-card [&_svg]:size-4"
        >
          {icon}
        </span>
      ) : null}
      <div className="min-w-0 flex-1 basis-[400px] text-[14px] leading-5">{children}</div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** 口径说明页脚。 */
export function FinanceFooterNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 flex items-start gap-2 text-[12px] leading-[18px] text-muted-foreground">
      <Info aria-hidden="true" className="mt-[2px] size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
