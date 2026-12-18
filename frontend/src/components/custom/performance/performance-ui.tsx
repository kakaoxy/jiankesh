"use client";

import * as React from "react";

import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import { cn } from "@/lib/utils";

import { ROLE_CHIP_CLASS } from "./performance-shared";

export function RoleChip({
  role,
  label,
  className,
}: {
  role: string;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-[5px] px-[7px] text-[12px] leading-4 font-semibold whitespace-nowrap",
        ROLE_CHIP_CLASS[role] ?? "bg-surface text-muted-foreground",
        className,
      )}
    >
      {label}
    </span>
  );
}

export function PointTag({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-[4px] bg-primary-soft px-[6px] text-[12px] leading-4 font-semibold whitespace-nowrap text-primary-text",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function GrayTag({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-[4px] bg-surface px-[6px] text-[12px] leading-4 font-medium whitespace-nowrap text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PerformanceNotice({
  tone = "neutral",
  title,
  children,
  action,
}: {
  tone?: "neutral" | "amber" | "red";
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const toneClass =
    tone === "amber"
      ? "border-pill-amber-ink/20 bg-pill-amber text-pill-amber-ink"
      : tone === "red"
        ? "border-primary-border bg-primary-soft text-foreground"
        : "border-border bg-card text-foreground";
  return (
    <div className={cn("flex items-start gap-3 rounded-[12px] border px-4 py-[13px]", toneClass)}>
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-full border border-current bg-card text-[12px] font-bold"
      >
        {tone === "amber" ? "!" : "i"}
      </span>
      <div className="min-w-0 flex-1 text-[13px] leading-[19px]">
        {title ? <b className="block font-semibold">{title}</b> : null}
        {children ? (
          <p
            className={cn(
              "m-0 text-[12px] leading-[18px]",
              tone === "neutral" ? "text-muted-foreground" : "text-current opacity-85",
            )}
          >
            {children}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0 self-center">{action}</div> : null}
    </div>
  );
}

export function LoadingBlock({ label = "加载中…" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="grid min-h-[220px] place-items-center rounded-[12px] border border-border bg-card text-[13px] text-muted-foreground shadow-subtle"
    >
      {label}
    </div>
  );
}

export function DataCard({
  children,
  className,
  padded = false,
}: {
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={cn(FINANCE_CARD_CLASS, padded && "p-5", className)}>{children}</section>
  );
}

export function CardTitle({
  children,
  small,
  className,
}: {
  children: React.ReactNode;
  small?: React.ReactNode;
  className?: string;
}) {
  return (
    <h2 className={cn("m-0 text-[16px] leading-6 font-semibold tracking-[-0.005em] text-foreground", className)}>
      {children}
      {small ? (
        <small className="ml-2 text-[12px] leading-[18px] font-normal text-muted-foreground">
          {small}
        </small>
      ) : null}
    </h2>
  );
}

export function CardSub({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("mt-[3px] mb-0 text-[13px] leading-[19px] text-muted-foreground", className)}>{children}</p>;
}

export function LinkButton({
  children,
  onClick,
  disabled,
  className,
  ariaLabel,
  title,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      className={cn(
        "cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[13px] leading-[19px] font-medium text-primary-text hover:underline hover:underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-45",
        className,
      )}
    >
      {children}
    </button>
  );
}
