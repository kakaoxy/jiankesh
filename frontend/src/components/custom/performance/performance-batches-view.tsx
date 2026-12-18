"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import {
  FINANCE_CARD_CLASS,
  FINANCE_TABLE_CLASS,
  FINANCE_TD_CLASS,
  FINANCE_TH_CLASS,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import { ApiError } from "@/lib/api-client";
import {
  fetchPerformanceReceiptBatches,
  type PerformanceReceiptBatchCard,
  type PerformanceReceiptBatches,
} from "@/lib/api/performance";
import { cn } from "@/lib/utils";

import { formatWan, formatYuan, pillTone } from "./performance-shared";
import { CardTitle, PerformanceNotice } from "./performance-ui";

function messageOf(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : "网络异常，请稍后重试。";
}

export function PerformanceBatchesView({
  epoch,
  onOpenBatch,
}: {
  epoch: number;
  onOpenBatch: (batchKey: string) => void;
}) {
  const [data, setData] = React.useState<PerformanceReceiptBatches | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [retryNonce, setRetryNonce] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    // 筛选或重试开启新一轮请求，先进入加载态并清掉旧错误。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchPerformanceReceiptBatches()
      .then((next) => {
        if (!cancelled) setData(next);
      })
      .catch((caught) => {
        if (!cancelled) setError(messageOf(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [epoch, retryNonce]);

  if (error) {
    return (
      <div className="rounded-[12px] border border-border bg-card shadow-subtle">
        <ErrorState
          title="银行回款批次加载失败"
          description={error}
          onRetry={() => setRetryNonce((value) => value + 1)}
        />
      </div>
    );
  }
  if (loading && !data) {
    return (
      <div className="grid min-h-[260px] place-items-center rounded-[12px] border border-border bg-card text-[13px] text-muted-foreground shadow-subtle">
        正在加载银行回款批次…
      </div>
    );
  }
  const batches = data?.batches ?? [];
  return (
    <div className="flex flex-col gap-3.5">
      <PerformanceNotice title="银行回款是“批”，不是月份。">
        一个批可以同时包含不同签单月的订单。每张订单仍用自己的签单月点数；只有使该订单对公积分应收结清的那笔到账所在批，才归属为它的结清批，并在本页展示该订单。
      </PerformanceNotice>
      {batches.length === 0 ? (
        <div className="rounded-[12px] border border-border bg-card shadow-subtle">
          <EmptyState
            variant="table"
            title="还没有银行回款批"
            description="财务确认对公积分回款结清后，订单归属的结清批才会出现在这里并成为待结算。"
          />
        </div>
      ) : (
        batches.map((batch) => (
          <BatchCard key={batch.batch_key} batch={batch} onOpen={() => onOpenBatch(batch.batch_key)} />
        ))
      )}
    </div>
  );
}

function BatchCard({
  batch,
  onOpen,
}: {
  batch: PerformanceReceiptBatchCard;
  onOpen: () => void;
}) {
  return (
    <section className={cn(FINANCE_CARD_CLASS, "overflow-hidden")}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-[18px] pt-[15px] pb-3">
        <div className="min-w-0">
          <CardTitle small={`${batch.batch_date_label} 到账 · ${batch.bank_label}`}>
            <span className="font-mono">{batch.batch_no}</span>
          </CardTitle>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-[17px] text-muted-foreground">
            <FinancePill tone="blue">
              <span aria-hidden="true" className="size-[5px] rounded-full bg-current" />
              {batch.month_tag}
            </FinancePill>
            <span>·</span>
            <span>含 {batch.order_count} 笔订单</span>
            <span>·</span>
            <span>待结 {formatYuan(batch.pending_amount)}</span>
            <span>·</span>
            <span>已结 {formatYuan(batch.settled_amount)}</span>
          </div>
        </div>
        <ActionButton variant="secondary" size="sm" onClick={onOpen}>
          查看本批待结算
        </ActionButton>
      </div>
      <div className="hidden overflow-x-auto border-t border-divider-soft min-[641px]:block">
        <table className={cn(FINANCE_TABLE_CLASS, "min-w-[760px]")} aria-label={`${batch.batch_no} 批内订单`}>
          <colgroup>
            <col className="w-[18%]" />
            <col className="w-[12%]" />
            <col className="w-[18%]" />
            <col className="w-[32%]" />
            <col className="w-[20%]" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={FINANCE_TH_CLASS}>订单</th>
              <th scope="col" className={FINANCE_TH_CLASS}>签单月</th>
              <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>签单商贷</th>
              <th scope="col" className={FINANCE_TH_CLASS}>销售月度点数</th>
              <th scope="col" className={FINANCE_TH_CLASS}>本批状态</th>
            </tr>
          </thead>
          <tbody>
            {batch.rows.map((row) => (
              <tr key={row.order_id} className="hover:bg-surface-hover">
                <td className={cn(FINANCE_TD_CLASS, "pl-[18px]")}>
                  <div className="font-mono text-[13px] font-semibold">{row.order_no}</div>
                  <div className="mt-0.5 text-[12px] text-muted-foreground">{row.sign_date}</div>
                </td>
                <td className={FINANCE_TD_CLASS}>
                  <span className="inline-flex h-5 items-center rounded-[4px] bg-primary-soft px-[6px] text-[12px] font-medium text-primary-text">
                    {row.month_label}
                  </span>
                </td>
                <td className={cn(FINANCE_TD_CLASS, "text-right font-mono font-semibold")}>
                  {formatWan(row.sign_amount)}
                </td>
                <td className={FINANCE_TD_CLASS}>{row.points_text}</td>
                <td className={FINANCE_TD_CLASS}>
                  <FinancePill tone={pillTone(row.status_tone)}>
                    <span aria-hidden="true" className="size-[5px] rounded-full bg-current" />
                    {row.status_label}
                  </FinancePill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-3 border-t border-divider-soft p-4 min-[641px]:hidden">
        {batch.rows.map((row) => (
          <article key={`${row.order_id}-mobile`} className="rounded-[10px] border border-border p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <b className="block font-mono text-[13px]">{row.order_no}</b>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">{row.sign_date}</span>
              </div>
              <span className="inline-flex h-5 items-center rounded-[4px] bg-primary-soft px-[6px] text-[12px] font-medium text-primary-text">
                {row.month_label}
              </span>
            </div>
            <div className="mt-2 flex items-start justify-between gap-3 text-[13px]">
              <span>
                <span className="block text-[12px] text-muted-foreground">签单商贷</span>
                <b className="font-mono">{formatWan(row.sign_amount)}</b>
              </span>
              <span className="text-right">
                <span className="block text-[12px] text-muted-foreground">本批状态</span>
                <FinancePill tone={pillTone(row.status_tone)}>{row.status_label}</FinancePill>
              </span>
            </div>
            <p className="mt-2 mb-0 text-[12px] leading-[18px] text-muted-foreground">
              销售月度点数：{row.points_text}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
