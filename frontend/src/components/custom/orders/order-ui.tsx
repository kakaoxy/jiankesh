"use client";

import * as React from "react";
import { CheckCircle2, ChevronLeft, SearchX, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { ActionButton } from "@/components/custom/action-button";
import { cn } from "@/lib/utils";
import type { PillTone } from "@/lib/orders/presentation";

const TONE_CLASSES: Record<PillTone, string> = {
  amber: "bg-pill-amber text-pill-amber-ink",
  blue: "bg-pill-blue text-pill-blue-ink",
  violet: "bg-pill-plum text-pill-plum-ink",
  teal: "bg-pill-green text-pill-green-ink",
  green: "bg-pill-green text-pill-green-ink",
  grey: "border-border bg-surface-hover text-muted-foreground",
  red: "border-primary-border bg-primary-soft text-primary-text",
  primary: "border-primary bg-primary text-white",
};

const DOT_CLASSES: Record<PillTone, string> = {
  amber: "bg-pill-amber-ink",
  blue: "bg-pill-blue-ink",
  violet: "bg-pill-plum-ink",
  teal: "bg-pill-green-ink",
  green: "bg-pill-green-ink",
  grey: "bg-text-faint",
  red: "bg-danger",
  primary: "bg-white",
};

export function Pill({
  tone,
  children,
  className,
  dot = true,
}: {
  tone: PillTone;
  children: React.ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[19px] shrink-0 items-center gap-1.5 rounded-full border px-2 text-[12px] font-semibold whitespace-nowrap",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {dot ? <span aria-hidden="true" className={cn("size-1.5 rounded-full", DOT_CLASSES[tone])} /> : null}
      {children}
    </span>
  );
}

export function OrderScreenHeader({
  eyebrow,
  title,
  badges,
  description,
  meta,
  actions,
  back,
}: {
  eyebrow: string;
  title: React.ReactNode;
  badges?: React.ReactNode;
  description?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="mb-4">
      {back ? (
        <Link
          href={back.href}
          className="mb-3 inline-flex h-7 items-center gap-1 rounded-[6px] pr-2 text-[12px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          <ChevronLeft aria-hidden="true" className="size-3.5" />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold tracking-[0.18em] text-primary-text uppercase">{eyebrow}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-[24px] leading-none font-semibold tracking-[-0.02em] text-foreground">{title}</h1>
            {badges}
          </div>
          {description ? <p className="mt-2 text-[13px] leading-[1.55] text-muted-foreground">{description}</p> : null}
          {meta ? <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">{meta}</div> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

export function OrderPanel({
  title,
  hint,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("overflow-hidden rounded-[12px] border border-border bg-card", className)}>
      {title || action ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-[15px] py-[11px]">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
            {hint ? <span className="text-[12px] text-muted-foreground">{hint}</span> : null}
          </div>
          {action}
        </div>
      ) : null}
      <div className={cn("px-[15px] py-[13px]", bodyClassName)}>{children}</div>
    </section>
  );
}

export function SectionTitle({
  index,
  title,
  hint,
  action,
}: {
  index: number;
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex size-[18px] items-center justify-center rounded-[6px] bg-primary-soft text-[12px] font-bold text-primary-text">
        {index}
      </span>
      <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
      {hint ? <span className="text-[12px] text-muted-foreground">{hint}</span> : null}
      {action ? <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

/**
 * 可编辑区块外壳：报单与签单确认共用，标题带序号，右侧放区块级动作。
 * 视觉与报单页原 FormSection 一致；只读展示页继续用 OrderPanel。
 */
export function OrderSection({
  index,
  title,
  hint,
  action,
  children,
  className,
}: {
  index: number;
  title: string;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-[12px] border border-divider bg-card", className)}>
      <header className="flex flex-wrap items-center gap-2 border-b border-divider px-4 py-3">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-semibold text-primary-text">
          {index}
        </span>
        <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
        {hint ? (
          <span className={cn("text-[12px] text-muted-foreground", !action && "ml-auto")}>{hint}</span>
        ) : null}
        {action ? <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div> : null}
      </header>
      <div className="flex flex-col gap-3 px-4 py-3.5">{children}</div>
    </section>
  );
}

export function InfoGrid({
  items,
  columns = 3,
}: {
  items: {
    label: string;
    value: React.ReactNode;
    full?: boolean;
    hint?: string;
    /** 030：次要金额（合同价/公积金/合计）弱化展示。 */
    muted?: boolean;
  }[];
  columns?: 2 | 3 | 4;
}) {
  const cols = columns === 4 ? "sm:grid-cols-4" : columns === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3";
  return (
    <dl className={cn("grid grid-cols-1 gap-x-3.5 gap-y-2.5", cols)}>
      {items.map((item) => (
        <div key={item.label} className={cn("min-w-0", item.full && "sm:col-span-full")}>
          <dt className="text-[12px] text-muted-foreground">{item.label}</dt>
          <dd
            className={cn(
              "mt-0.5 truncate text-[13px]",
              item.muted ? "font-normal text-muted-foreground" : "font-medium text-foreground",
            )}
          >
            {item.value}
          </dd>
          {item.hint ? <p className="mt-0.5 text-[12px] text-muted-foreground">{item.hint}</p> : null}
        </div>
      ))}
    </dl>
  );
}

export function KV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 border-b border-divider-users/70 py-[7px] last:border-b-0">
      <dt className="shrink-0 text-[12px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-[12px] font-medium text-foreground">{children}</dd>
    </div>
  );
}

export function RailCard({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-[12px] border border-border bg-card p-[14px]", className)}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export type StepperStep = {
  label: string;
  hint?: string;
  state: "done" | "on" | "todo";
};

export function OrderStepper({ steps, className }: { steps: StepperStep[]; className?: string }) {
  return (
    <div className={cn("overflow-x-auto rounded-[12px] border border-border bg-card px-[14px] py-[9px]", className)}>
      <ol className="relative flex min-w-[820px] items-center">
        {steps.map((step, index) => (
          <li key={step.label} className="relative flex min-w-0 flex-1 items-center gap-2 py-1">
            <span
              className={cn(
                "relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full border text-[12px] font-bold",
                step.state === "done" && "border-primary-border bg-primary-soft text-primary-text",
                step.state === "on" && "border-primary bg-primary text-white",
                step.state === "todo" && "border-border bg-card text-text-faint",
              )}
            >
              {index + 1}
            </span>
            <div className="min-w-0 pr-2">
              <p
                className={cn(
                  "truncate text-[12px] font-semibold",
                  step.state === "on" ? "text-foreground" : step.state === "done" ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {step.label}
              </p>
              {step.hint ? (
                <p
                  className={cn(
                    "mt-0.5 truncate text-[12px]",
                    step.state === "on" ? "text-primary-text" : "text-muted-foreground",
                  )}
                >
                  {step.hint}
                </p>
              ) : null}
            </div>
            {index < steps.length - 1 ? (
              <span
                aria-hidden="true"
                className={cn("h-px min-w-3 flex-1", step.state === "done" ? "bg-primary-border" : "bg-border")}
              />
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

export type OrderLoadStatus = "loading" | "not_found" | "error";

/**
 * 操作页统一取单三态：首帧骨架、404 未找到、加载失败可重试。
 * 页面不再各自渲染“未找到”，避免 loading 首帧误报。
 */
export function OrderLoadState({
  status,
  error,
  onRetry,
  backHref,
  backLabel = "返回订单名册",
  notFoundTitle = "未找到该订单",
  notFoundDescription = "订单可能已被取消，或链接中的订单编号不正确。",
  loadingLabel = "正在加载订单信息…",
  className,
}: {
  status: OrderLoadStatus;
  error?: string | null;
  onRetry?: () => void;
  backHref?: string;
  backLabel?: string;
  notFoundTitle?: string;
  notFoundDescription?: string;
  loadingLabel?: string;
  className?: string;
}) {
  if (status === "loading") {
    return (
      <div
        aria-busy="true"
        aria-live="polite"
        className={cn("rounded-[12px] border border-border bg-card p-[18px]", className)}
      >
        <span className="sr-only">{loadingLabel}</span>
        <div aria-hidden="true">
          <div className="h-[10px] w-[132px] animate-pulse rounded bg-secondary" />
          <div className="mt-2.5 h-[26px] w-[220px] max-w-full animate-pulse rounded bg-secondary" />
          <div className="mt-4 grid gap-2.5">
            <div className="h-[46px] animate-pulse rounded-[8px] bg-secondary" />
            <div className="h-[46px] animate-pulse rounded-[8px] bg-secondary" />
            <div className="h-[46px] animate-pulse rounded-[8px] bg-secondary" />
          </div>
        </div>
        <p className="mt-3 text-[12px] text-muted-foreground">{loadingLabel}</p>
      </div>
    );
  }

  const failed = status === "error";
  return (
    <div className={cn("rounded-[12px] border border-border bg-card", className)}>
      <div className="flex min-h-[280px] flex-col items-center justify-center px-6 py-10 text-center">
        <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary-text">
          {failed ? (
            <TriangleAlert aria-hidden="true" className="size-[22px]" strokeWidth={1.5} />
          ) : (
            <SearchX aria-hidden="true" className="size-[22px]" strokeWidth={1.5} />
          )}
        </span>
        <p className="m-0 text-[14px] font-bold text-foreground">
          {failed ? "订单加载失败" : notFoundTitle}
        </p>
        <p className="mt-[6px] mb-0 max-w-[360px] text-[13px] leading-[1.6] text-muted-foreground">
          {failed ? error || "服务暂时不可用，请稍后重试。" : notFoundDescription}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          {failed && onRetry ? (
            <ActionButton variant="secondary" size="sm" onClick={onRetry}>
              重试
            </ActionButton>
          ) : null}
          {backHref ? (
            <Link href={backHref} className="inline-flex text-[13px] font-semibold text-primary-text underline">
              {backLabel}
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function SuccessBanner({
  title,
  description,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-[8px] border bg-pill-green p-[14px]">
      <div className="flex items-start gap-2.5">
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-pill-green-ink" />
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-pill-green-ink">{title}</p>
          {description ? <div className="mt-1 text-[12px] leading-[1.6] text-pill-green-ink">{description}</div> : null}
          {children ? <div className="mt-3 flex flex-wrap gap-2">{children}</div> : null}
        </div>
      </div>
    </div>
  );
}

export function WarningBanner({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start gap-2 rounded-[8px] border bg-pill-amber px-3 py-2.5", className)}>
      <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0 text-pill-amber-ink" />
      <p className="text-[12px] leading-[1.55] text-pill-amber-ink">{children}</p>
    </div>
  );
}

export function AmountCompare({
  application,
  approved,
  actual,
}: {
  application: number;
  approved: number;
  actual?: number;
}) {
  const diff = approved - application;
  return (
    <div className="grid grid-cols-3 gap-2">
      <div className="rounded-[8px] bg-surface-hover px-3 py-2">
        <p className="text-[12px] text-muted-foreground">申请金额</p>
        <p className="mt-0.5 text-[14px] font-semibold text-foreground">{formatWan(application)} 万</p>
      </div>
      <div className="rounded-[8px] bg-primary-soft px-3 py-2">
        <p className="text-[12px] text-muted-foreground">实际审批</p>
        <p className="mt-0.5 text-[14px] font-semibold text-primary-text">{formatWan(approved)} 万</p>
      </div>
      <div className="rounded-[8px] bg-surface-hover px-3 py-2">
        <p className="text-[12px] text-muted-foreground">差额</p>
        <p
          className={cn(
            "mt-0.5 text-[14px] font-semibold",
            diff === 0 ? "text-foreground" : diff < 0 ? "text-primary-text" : "text-pill-green-ink",
          )}
        >
          {diff > 0 ? "+" : ""}
          {formatWan(diff)} 万
        </p>
      </div>
      {actual !== undefined ? (
        <p className="col-span-3 text-[12px] text-muted-foreground">
          签约金额与放款金额差异以银行回单为准；当前登记放款 {formatWan(actual)} 万。
        </p>
      ) : null}
    </div>
  );
}

function formatWan(value: number): string {
  return value.toLocaleString("zh-CN");
}
