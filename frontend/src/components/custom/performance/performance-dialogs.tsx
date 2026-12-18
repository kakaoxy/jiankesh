"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import { EmptyState } from "@/components/custom/empty-state";
import {
  FinanceDrawer,
  FinanceModal,
  FinancePill,
  FINANCE_TABLE_CLASS,
  FINANCE_TD_CLASS,
  FINANCE_TH_CLASS,
} from "@/components/custom/finance/finance-ui";
import type {
  PerformanceCalculation,
  PerformanceDebtDetail,
} from "@/lib/api/performance";
import { cn } from "@/lib/utils";

import {
  formatSignedYuan,
  formatYuan,
  isZeroMoney,
  pillTone,
} from "./performance-shared";
import { PerformanceNotice, RoleChip } from "./performance-ui";

export function PerformanceCalculationDrawer({
  open,
  loading,
  error,
  data,
  onClose,
  onRetry,
}: {
  open: boolean;
  loading: boolean;
  error: string | null;
  data: PerformanceCalculation | null;
  onClose: () => void;
  onRetry: () => void;
}) {
  const description = data
    ? `${data.sign_date} · ${data.month_label} 签单 · ${
        data.receipt_batch
          ? `${data.receipt_batch.batch_no} · ${data.receipt_batch.batch_date ?? ""} 到账`
          : "对公积分尚未结清"
      }`
    : "只读查看该订单每位员工的本单核算。";
  return (
    <FinanceDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={data?.order_no ?? "核算明细"}
      description={description}
      footer={
        <ActionButton variant="secondary" onClick={onClose}>
          关闭
        </ActionButton>
      }
    >
      {loading ? (
        <div className="grid min-h-[240px] place-items-center text-[13px] text-muted-foreground">
          正在加载核算明细…
        </div>
      ) : error ? (
        <div role="alert" className="rounded-[8px] bg-primary-soft px-3 py-3 text-[13px] text-primary-text">
          {error}
          <div className="mt-2">
            <ActionButton size="sm" variant="secondary" onClick={onRetry}>
              重试
            </ActionButton>
          </div>
        </div>
      ) : data ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <FinancePill tone={pillTone(data.status_tone)}>
              <span aria-hidden="true" className="size-[5px] rounded-full bg-current" />
              {data.status_label}
            </FinancePill>
            {data.receipt_batch?.bank_label ? (
              <span className="text-[12px] text-muted-foreground">{data.receipt_batch.bank_label}</span>
            ) : null}
          </div>
          <section>
            <h3 className="m-0 mb-2 text-[12px] leading-[17px] font-semibold tracking-[0.04em] text-muted-foreground">
              每个员工在本单的签单月点数
            </h3>
            <div className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[8px] border border-border bg-surface-group px-3.5 py-2.5 text-[13px] leading-[19px] text-muted-foreground">
              <span>
                本单签单商贷 <b className="font-semibold text-foreground">{formatYuan(data.sign_amount)}</b>
              </span>
              <span>·</span>
              <b className="font-semibold text-foreground">{data.point_note}</b>
            </div>
            {data.entries.length === 0 ? (
              <EmptyState
                title="本单没有可核算的计佣行"
                description="请检查员工分配或规则版本。"
                className="min-h-[160px]"
              />
            ) : (
              <div className="flex flex-col gap-2.5">
                {data.entries.map((entry) => (
                  <div
                    key={`${entry.person_id}-${entry.role}`}
                    className="rounded-[8px] border border-border bg-surface-group px-3.5 py-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <b className="font-semibold">{entry.person_name}</b>
                        <RoleChip role={entry.role} label={entry.role_label} />
                        <span className="inline-flex h-5 items-center rounded-[4px] bg-primary-soft px-[6px] text-[12px] font-medium text-primary-text">
                          {entry.point_display}
                        </span>
                      </div>
                      <b className="shrink-0 font-mono text-[13px]">{formatYuan(entry.target_amount)}</b>
                    </div>
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Metric label="本单应计（当前）" value={formatYuan(entry.target_amount)} />
                      <Metric
                        label="已结算原额"
                        value={formatYuan(entry.original_settled_amount)}
                      />
                      <Metric
                        label={entry.adjust_label}
                        value={formatSignedYuan(entry.adjustment_amount)}
                        tone={
                          entry.adjustment_amount.startsWith("-")
                            ? "danger"
                            : entry.adjustment_amount.startsWith("+") ||
                                (!isZeroMoney(entry.adjustment_amount) && entry.adjustment_amount !== "0.00")
                              ? "primary"
                              : undefined
                        }
                      />
                    </div>
                    {entry.note ? (
                      <p className="mt-2 mb-0 text-[12px] leading-[18px] text-muted-foreground">
                        {entry.note}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </FinanceDrawer>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "danger" | "primary";
}) {
  return (
    <div className="rounded-[6px] border border-divider-soft bg-card px-2.5 py-2">
      <span className="block text-[12px] leading-4 text-muted-foreground">{label}</span>
      <b
        className={cn(
          "mt-0.5 block font-mono text-[12px] leading-[17px] font-semibold whitespace-nowrap",
          tone === "danger" && "text-danger-deep",
          tone === "primary" && "text-primary-text",
        )}
      >
        {value}
      </b>
    </div>
  );
}

export function PerformanceDebtModal({
  open,
  loading,
  error,
  data,
  onClose,
  onRetry,
  onOpenHistory,
}: {
  open: boolean;
  loading: boolean;
  error: string | null;
  data: PerformanceDebtDetail | null;
  onClose: () => void;
  onRetry: () => void;
  onOpenHistory: (personId: number) => void;
}) {
  return (
    <FinanceModal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={data ? `原待扣明细 · ${data.person_name}` : "原待扣明细"}
      description={
        data
          ? `待扣 ${formatYuan(data.total_debt)} · 共 ${data.count} 笔已结算订单的回调`
          : "正在读取待扣来源。"
      }
      widthClassName="w-[min(820px,calc(100vw-32px))]"
      footer={
        <>
          <ActionButton
            variant="secondary"
            onClick={() => data && onOpenHistory(data.person_id)}
            disabled={!data}
          >
            看全部已结算与调整
          </ActionButton>
          <ActionButton onClick={onClose}>关闭明细</ActionButton>
        </>
      }
    >
      {loading ? (
        <div className="grid min-h-[220px] place-items-center text-[13px] text-muted-foreground">
          正在加载待扣明细…
        </div>
      ) : error ? (
        <div role="alert" className="rounded-[8px] bg-primary-soft px-3 py-3 text-[13px] text-primary-text">
          {error}
          <div className="mt-2">
            <ActionButton size="sm" variant="secondary" onClick={onRetry}>
              重试
            </ActionButton>
          </div>
        </div>
      ) : data ? (
        <>
          <PerformanceNotice tone="amber" title={data.cause_text} />
          <div className="mt-3 hidden overflow-x-auto min-[641px]:block">
            <table className={cn(FINANCE_TABLE_CLASS, "min-w-[720px]")} aria-label="原待扣订单明细">
              <colgroup>
                <col className="w-[22%]" />
                <col className="w-[15%]" />
                <col className="w-[18%]" />
                <col className="w-[18%]" />
                <col className="w-[18%]" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={FINANCE_TH_CLASS}>订单 / 签单月</th>
                  <th scope="col" className={FINANCE_TH_CLASS}>签单月点数</th>
                  <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>原结算</th>
                  <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>回调</th>
                  <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>回调后应结</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={`${row.order_id}-${row.role}`}>
                    <td className={FINANCE_TD_CLASS}>
                      <div className="font-mono text-[13px] font-semibold">{row.order_no}</div>
                      <div className="mt-0.5 text-[12px] text-muted-foreground">{row.month_label}</div>
                    </td>
                    <td className={FINANCE_TD_CLASS}>
                      <b className="font-mono font-semibold text-danger-deep">{row.point_display}</b>
                      <div className="mt-0.5 text-[12px] text-muted-foreground">{row.role_label}</div>
                    </td>
                    <td className={cn(FINANCE_TD_CLASS, "text-right font-mono")}>
                      {formatYuan(row.original_settled_amount)}
                    </td>
                    <td className={cn(FINANCE_TD_CLASS, "text-right font-mono text-danger-deep")}>
                      {formatSignedYuan(row.adjustment_amount)}
                    </td>
                    <td className={cn(FINANCE_TD_CLASS, "text-right font-mono")}>
                      {formatYuan(row.net_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-col gap-3 min-[641px]:hidden">
            {data.rows.map((row) => (
              <article key={`${row.order_id}-${row.role}-mobile`} className="rounded-[8px] border border-border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <b className="block font-mono text-[13px]">{row.order_no}</b>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">
                      {row.month_label} · {row.role_label}
                    </span>
                  </div>
                  <b className="font-mono text-[13px] text-danger-deep">{row.point_display}</b>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-[13px]">
                  <span>
                    <span className="block text-[12px] text-muted-foreground">原结算</span>
                    <b className="font-mono">{formatYuan(row.original_settled_amount)}</b>
                  </span>
                  <span>
                    <span className="block text-[12px] text-muted-foreground">回调</span>
                    <b className="font-mono text-danger-deep">{formatSignedYuan(row.adjustment_amount)}</b>
                  </span>
                  <span>
                    <span className="block text-[12px] text-muted-foreground">回调后应结</span>
                    <b className="font-mono">{formatYuan(row.net_amount)}</b>
                  </span>
                </div>
              </article>
            ))}
          </div>
          <p className="mt-3 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            抵扣规则：同一员工以后各月、各角色的正向佣金自动抵扣；不足部分结转，不转给他人，不出现负实发。
          </p>
        </>
      ) : null}
    </FinanceModal>
  );
}
