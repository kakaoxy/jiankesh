"use client";

import * as React from "react";

import { FINANCE_TD_CLASS } from "@/components/custom/finance/finance-ui";
import { ApiError } from "@/lib/api-client";
import type {
  PerformancePendingRow,
  PerformancePreviewResponse,
} from "@/lib/api/performance";
import { cn } from "@/lib/utils";

import {
  formatSignedYuan,
  formatWan,
  formatYuan,
  isZeroMoney,
} from "./performance-shared";
import {
  GrayTag,
  LinkButton,
  PointTag,
  RoleChip,
} from "./performance-ui";

export function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12px] leading-[17px] font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function PendingRow({
  row,
  selected,
  disabled,
  onToggle,
  onOpenCalculation,
}: {
  row: PerformancePendingRow;
  selected: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onOpenCalculation: () => void;
}) {
  return (
    <tr className="hover:bg-surface-hover">
      <td className={cn(FINANCE_TD_CLASS, "pl-4")}>
        <input
          type="checkbox"
          checked={selected}
          disabled={disabled}
          onChange={onToggle}
          aria-label={`选择 ${row.person_name} 在 ${row.order_no} 的佣金`}
          className="size-4 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-45"
        />
      </td>
      <td className={FINANCE_TD_CLASS}>
        <div className="font-mono text-[13px] leading-[18px] font-semibold whitespace-nowrap">
          {row.order_no}
        </div>
        <div className="mt-0.5 text-[12px] leading-[17px] text-muted-foreground">{row.sign_date}</div>
      </td>
      <td className={FINANCE_TD_CLASS}>
        <div className="flex flex-col items-start gap-1">
          <span className="font-semibold">{row.person_name}</span>
          <RoleChip role={row.role} label={row.role_label} />
        </div>
      </td>
      <td className={FINANCE_TD_CLASS}>
        <div className="flex flex-wrap items-center gap-1.5">
          <b className="font-mono text-[13px] font-semibold text-primary-text">{row.point_text}</b>
          <PointTag>{row.month_label}</PointTag>
        </div>
        <div className="mt-1 text-[12px] leading-[17px] text-muted-foreground">{row.point_sub}</div>
      </td>
      <td className={cn(FINANCE_TD_CLASS, "text-right font-mono font-semibold tabular-nums")}>
        {formatWan(row.sign_amount)}
      </td>
      <td className={cn(FINANCE_TD_CLASS, "text-right font-mono font-semibold text-primary-text tabular-nums")}>
        {formatYuan(row.pending_amount)}
      </td>
      <td className={FINANCE_TD_CLASS}>
        <div className="font-mono text-[12px] leading-[18px] font-semibold">{row.batch_no ?? "—"}</div>
        <div className="mt-0.5 text-[12px] leading-[17px] text-muted-foreground">
          {row.batch_date ?? ""}
        </div>
      </td>
      <td className={cn(FINANCE_TD_CLASS, "pr-5 text-right")}>
        <LinkButton onClick={onOpenCalculation}>核算明细</LinkButton>
      </td>
    </tr>
  );
}

export function PendingMobileRow({
  row,
  selected,
  disabled,
  onToggle,
  onOpenCalculation,
}: {
  row: PerformancePendingRow;
  selected: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onOpenCalculation: () => void;
}) {
  return (
    <article className="rounded-[10px] border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <label className="flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={selected}
            disabled={disabled}
            onChange={onToggle}
            aria-label={`选择 ${row.person_name} 在 ${row.order_no} 的佣金`}
            className="mt-1 size-4 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-45"
          />
          <span>
            <b className="block font-mono text-[13px]">{row.order_no}</b>
            <span className="mt-0.5 block text-[12px] text-muted-foreground">{row.sign_date}</span>
          </span>
        </label>
        <div className="flex flex-col items-end gap-1">
          <b>{row.person_name}</b>
          <RoleChip role={row.role} label={row.role_label} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <b className="font-mono text-[13px] text-primary-text">{row.point_text}</b>
        <PointTag>{row.month_label}</PointTag>
        <GrayTag>{row.role_label}</GrayTag>
      </div>
      <p className="mt-1 mb-0 text-[12px] leading-[18px] text-muted-foreground">{row.point_sub}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
        <span>
          <span className="block text-[12px] text-muted-foreground">本单签单额</span>
          <b className="font-mono">{formatWan(row.sign_amount)}</b>
        </span>
        <span>
          <span className="block text-[12px] text-muted-foreground">本单应结</span>
          <b className="font-mono text-primary-text">{formatYuan(row.pending_amount)}</b>
        </span>
        <span className="col-span-2">
          <span className="block text-[12px] text-muted-foreground">银行回款批</span>
          <b className="font-mono text-[12px]">{row.batch_no ?? "—"} · {row.batch_date ?? ""}</b>
        </span>
      </div>
      <div className="mt-3 border-t border-divider-soft pt-3 text-right">
        <LinkButton onClick={onOpenCalculation}>核算明细</LinkButton>
      </div>
    </article>
  );
}

export function PreviewBody({
  preview,
  onOpenDebt,
}: {
  preview: PerformancePreviewResponse;
  onOpenDebt: (personId: number) => void;
}) {
  return (
    <>
      <div className="mt-2.5">
        {preview.groups.map((group, index) => (
          <div
            key={`${group.person_id}-${group.month}-${group.role}-${group.kind}-${index}`}
            className="flex items-start justify-between gap-3 border-b border-divider-soft py-2.5 last:border-b-0"
          >
            <div className="min-w-0">
              <b className="flex flex-wrap items-center gap-1.5 text-[13px] leading-[19px] font-semibold">
                {group.person_name}
                <RoleChip role={group.role} label={group.role_label} />
                <PointTag>{group.rate_label}</PointTag>
              </b>
              <span className="mt-1 block text-[12px] leading-[17px] text-muted-foreground">
                {group.month_label} · {group.count} 笔 · {group.kind_label}
              </span>
            </div>
            <span
              className={cn(
                "shrink-0 font-mono text-[13px] font-semibold tabular-nums",
                group.delta_amount.startsWith("-") ? "text-danger-deep" : "text-primary-text",
              )}
            >
              {formatSignedYuan(group.delta_amount)}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-2.5 border-t border-border pt-3">
        {preview.people.map((person) => (
          <div key={person.person_id} className="text-[12px] leading-[18px] text-muted-foreground">
            <div className="flex justify-between gap-3 text-[13px] leading-[19px] text-foreground">
              <b className="font-semibold">{person.person_name}</b>
              <span className="font-semibold text-primary-text">
                实发 {formatYuan(person.paid_amount)}
              </span>
            </div>
            <span>
              本次确认 {formatSignedYuan(person.delta_amount)} ·{" "}
              {isZeroMoney(person.debt_before_amount) ? (
                <>原待扣 {formatYuan(person.debt_before_amount)}</>
              ) : (
                <LinkButton
                  onClick={() => onOpenDebt(person.person_id)}
                  title="点击查看这笔待扣来自哪些订单"
                  className="font-semibold underline underline-offset-2"
                >
                  原待扣 {formatYuan(person.debt_before_amount)} ↗
                </LinkButton>
              )}{" "}
              · 抵扣 {formatYuan(person.withheld_amount)}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-end justify-between gap-3 border-t border-border pt-3">
        <span className="text-[12px] text-muted-foreground">
          本次实发合计
          <small className="mt-1 block text-[12px]">
            确认 {formatSignedYuan(preview.totals.delta_amount)} · 抵扣{" "}
            {formatYuan(preview.totals.withheld_amount)}
          </small>
        </span>
        <b className="font-mono text-[24px] leading-[30px] font-bold text-primary-text tabular-nums">
          {formatYuan(preview.totals.paid_amount)}
        </b>
      </div>
    </>
  );
}


export type PerformanceWorkbenchProps = {
  employeeFilter: string;
  monthFilter: string;
  batchFilter: string;
  onEmployeeFilter: (value: string) => void;
  onMonthFilter: (value: string) => void;
  onBatchFilter: (value: string) => void;
  epoch: number;
  onOpenDebt: (personId: number) => void;
  onOpenCalculation: (orderId: number) => void;
  onDataChanged: () => void;
};

export function workbenchErrorMessage(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : "网络异常，请稍后重试。";
}
