"use client";

import type { ReactNode } from "react";

import { CARD_CLASS, CARD_PAD_CLASS } from "@/components/custom/workbench/workbench-shared";
import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("block animate-pulse rounded-[6px] bg-surface-soft motion-reduce:animate-none", className)}
    />
  );
}

export function LoadingRegion({
  label = "加载中",
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-[18px]">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function PeriodBandSkeleton() {
  return (
    <div className={cn(CARD_CLASS, "grid overflow-hidden min-[961px]:grid-cols-3")}>
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          className={cn(
            "min-w-0 px-6 pt-[19px] pb-[18px] max-[960px]:px-[18px] max-[960px]:py-4",
            index > 0 && "border-t border-border min-[961px]:border-t-0 min-[961px]:border-l",
          )}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-24" />
          </div>
          <div className="flex items-end gap-6">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-3 w-10" />
              <Skeleton className="h-10 w-24" />
            </div>
            <div className="flex flex-col gap-2 border-l border-divider-soft pl-5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-10 w-32" />
            </div>
          </div>
          <Skeleton className="mt-2 h-3 w-40" />
        </div>
      ))}
    </div>
  );
}

export function ChartSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn(CARD_CLASS, className)}>
      <div className="px-6 pt-5 max-[640px]:px-[18px]">
        <Skeleton className="h-6 w-44" />
        <Skeleton className="mt-2 h-4 w-64 max-w-full" />
      </div>
      <div className="flex h-[218px] items-end gap-3 px-6 pt-4 max-[640px]:gap-1.5 max-[640px]:px-3.5">
        {["h-24", "h-16", "h-28", "h-20", "h-28", "h-32"].map((height, index) => (
          <div key={index} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
            <Skeleton className="h-4 w-10 max-w-full" />
            <Skeleton className={cn("w-[min(54px,62%)] rounded-b-none", height)} />
            <Skeleton className="h-4 w-8" />
            <Skeleton className="h-3 w-8" />
          </div>
        ))}
      </div>
      <div className="border-t border-divider-soft px-6 py-3">
        <Skeleton className="h-3 w-80 max-w-full" />
      </div>
    </div>
  );
}

export function SnapshotSkeleton() {
  return (
    <div className={cn(CARD_CLASS, "flex flex-col")}>
      <div className={CARD_PAD_CLASS}>
        <Skeleton className="h-6 w-32" />
        <Skeleton className="mt-2 h-4 w-48" />
      </div>
      <div className="flex flex-1 flex-col gap-4 px-6 pb-2">
        {[0, 1, 2].map((index) => (
          <div key={index} className="border-b border-divider-soft pb-3 last:border-b-0">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-5 w-28" />
            </div>
            <Skeleton className="mt-2 h-1 w-full" />
            <Skeleton className="mt-2 h-3 w-48 max-w-full" />
          </div>
        ))}
      </div>
      <div className="border-t border-divider-soft px-6 py-3">
        <Skeleton className="h-3 w-72 max-w-full" />
      </div>
    </div>
  );
}

export function TwoColSkeleton() {
  return (
    <div className="grid gap-4 min-[961px]:grid-cols-2">
      {[0, 1].map((index) => (
        <div key={index} className={CARD_CLASS}>
          <div className={CARD_PAD_CLASS}>
            <Skeleton className="h-6 w-36" />
            <Skeleton className="mt-2 h-4 w-56 max-w-full" />
          </div>
          <div className="flex flex-col gap-3 px-6 pb-4">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center gap-3">
                <Skeleton className="size-7 shrink-0 rounded-full" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({
  columns = 4,
  rows = 5,
  withToolbar = true,
}: {
  columns?: number;
  rows?: number;
  withToolbar?: boolean;
}) {
  return (
    <div className={cn(CARD_CLASS, "overflow-hidden")}>
      {withToolbar ? (
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-[18px] pb-[15px] max-[640px]:px-[18px]">
          <div>
            <Skeleton className="h-6 w-44" />
            <Skeleton className="mt-2 h-4 w-64 max-w-full" />
          </div>
          <Skeleton className="h-8 w-40" />
        </div>
      ) : null}
      <div className="flex flex-col">
        <div className="flex h-11 items-center gap-4 border-y border-border bg-surface-raised px-6 max-[640px]:hidden">
          {Array.from({ length: columns }).map((_, index) => (
            <Skeleton key={index} className={cn("h-3", index === 0 ? "w-28" : "w-16")} />
          ))}
        </div>
        {Array.from({ length: rows }).map((_, row) => (
          <div
            key={row}
            className="flex flex-wrap items-center gap-4 border-b border-divider-soft px-6 py-3 last:border-b-0 max-[640px]:px-[18px]"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <Skeleton className="size-[30px] shrink-0 rounded-full" />
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
            {Array.from({ length: Math.max(0, columns - 1) }).map((_, cell) => (
              <Skeleton key={cell} className="h-5 w-16" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function FinanceKpiSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 min-[641px]:grid-cols-2 min-[961px]:grid-cols-3">
      {[0, 1, 2].map((index) => (
        <div key={index} className={cn(CARD_CLASS, "flex flex-col gap-2 px-[22px] pt-[19px] pb-[18px]")}>
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Skeleton className="h-10 w-44 max-w-full" />
          <Skeleton className="h-1 w-full" />
          <Skeleton className="h-3 w-48 max-w-full" />
        </div>
      ))}
    </div>
  );
}

export function FinanceViewSkeleton() {
  return (
    <LoadingRegion label="财务数据加载中">
      <FinanceKpiSkeleton />
      <Skeleton className="h-12 w-full rounded-[8px]" />
      <div className="grid items-stretch gap-4 min-[1181px]:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.82fr)]">
        <ChartSkeleton />
        <div className={cn(CARD_CLASS, "flex flex-col gap-4 p-6")}>
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-10 w-40" />
          <Skeleton className="h-4 w-48" />
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-5 w-full" />
          ))}
        </div>
      </div>
      <TableSkeleton columns={5} rows={4} />
      <TableSkeleton columns={5} rows={4} />
    </LoadingRegion>
  );
}
