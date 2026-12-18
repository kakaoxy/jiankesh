"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import { FinanceDrawer } from "@/components/custom/finance/finance-ui";
import { ApiError } from "@/lib/api-client";
import {
  closeFinanceImportBatch,
  confirmFinanceImportBatch,
  type FinanceImportBatchDetail,
  type FinanceImportConfirmExpectedRow,
} from "@/lib/api/finance";
import { formatAmount } from "@/lib/finance/format";

import { displayClient } from "./imports-shared";

function errorMessage(caught: unknown): string {
  if (caught instanceof ApiError) return caught.message;
  return "网络异常，请稍后重试。";
}

export function ImportConfirmDrawer({
  detail,
  onClose,
  onDone,
  onRefresh,
}: {
  detail: FinanceImportBatchDetail;
  onClose: () => void;
  onDone: (updated: FinanceImportBatchDetail, message: string) => void;
  onRefresh: () => Promise<boolean>;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const readyRows = detail.rows.filter((row) => row.status === "ready");
  const expectedRows: FinanceImportConfirmExpectedRow[] = readyRows.flatMap((row) =>
    row.matched_order
      ? [{ row_id: row.id, finance_order_id: row.matched_order.finance_order_id }]
      : [],
  );
  const allReadyBound = expectedRows.length === readyRows.length;
  const canSubmit =
    detail.parse_status === "parsed" &&
    !detail.closed_at &&
    !detail.read_only &&
    readyRows.length > 0 &&
    allReadyBound;

  async function submit() {
    if (busy || !canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await confirmFinanceImportBatch(
        detail.id,
        expectedRows,
      );
      onDone(
        updated,
        `本批累计已确认入账 ${updated.posted_count} 行 · ${formatAmount(updated.posted_total)} 积分（按本批${updated.caliber_label}口径整项结清）`,
      );
    } catch (caught) {
      setError(errorMessage(caught));
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 422)) {
        await onRefresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <FinanceDrawer
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="确认本次入账"
      description={`以下行将按本批已确认的 ${detail.caliber_label} 口径生成银行回款，并整项结清对应未结项。`}
      submitting={busy}
      footer={
        <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2">
          <ActionButton variant="secondary" size="lg" onClick={onClose} disabled={busy}>
            返回检查
          </ActionButton>
          <ActionButton size="lg" onClick={submit} disabled={busy || !canSubmit}>
            {busy
              ? "正在入账…"
              : canSubmit
                ? `确认入账 · ${formatAmount(detail.confirm_total)} 积分`
                : readyRows.length > 0 && !allReadyBound
                  ? "匹配订单信息缺失，请刷新"
                  : "暂无可确认行"}
          </ActionButton>
        </div>
      }
    >
      {error ? (
        <p
          role="alert"
          className="m-0 rounded-[6px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12px] leading-[18px] text-danger-deep"
        >
          {error}
        </p>
      ) : null}
      <div className="overflow-hidden rounded-[8px] border border-border">
        <div className="flex items-center justify-between gap-3 bg-surface-raised px-3 py-2.5 text-[12px] leading-4 font-semibold text-muted-foreground">
          <span className="min-w-0 flex-1">待入账对账行</span>
          <span className="w-[92px] shrink-0 text-right">本批口径 / 项数</span>
          <span className="w-[92px] shrink-0 text-right">结算金额</span>
        </div>
        <div className="max-h-[300px] overflow-y-auto">
          {readyRows.map((row) => (
            <div
              key={row.id}
              className="flex items-center justify-between gap-3 border-t border-divider-soft px-3 py-2.5 text-[13px] leading-[18px]"
            >
              <span className="min-w-0 flex-1">
                <b className="font-semibold text-foreground">{displayClient(row)}</b>{" "}
                <span className="text-[12px] text-muted-foreground">
                  · {row.matched_order?.finance_no ?? "—"} · 行 #{row.row_no}
                </span>
              </span>
              <span className="w-[92px] shrink-0 text-right text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">
                {detail.caliber_label} · 1 项
              </span>
              <span className="w-[92px] shrink-0 text-right font-mono text-[12px] font-semibold whitespace-nowrap text-primary-text tabular-nums">
                {row.settlement_amount ? formatAmount(row.settlement_amount) : "—"}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 border-t border-border bg-surface-raised px-3 py-2.5 text-[13px] leading-[18px] font-semibold">
            <span className="min-w-0 flex-1">
              合计 {detail.confirm_count} 行 · {detail.confirm_order_count} 张订单
            </span>
            <span className="w-[92px] shrink-0 text-right text-[12px] whitespace-nowrap text-muted-foreground">
              {detail.confirm_item_count} 项
            </span>
            <span className="w-[92px] shrink-0 text-right font-mono text-[12px] font-semibold whitespace-nowrap text-primary-text tabular-nums">
              {formatAmount(detail.confirm_total)}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 rounded-[8px] border border-border bg-surface-raised px-4 py-3.5 text-[13px] leading-5">
        <div className="flex items-start justify-between gap-3">
          <span className="text-muted-foreground">不进入本次</span>
          <b className="font-semibold text-foreground">{detail.excluded_count} 行</b>
        </div>
        <div className="flex items-start justify-between gap-3">
          <span className="text-muted-foreground">不进入原因</span>
          <b className="text-right font-semibold text-foreground">异常、已关闭或金额不符</b>
        </div>
      </div>

      <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">
        提交时后端会重新加锁并校验最新未结项与日期；任一行失效则本次全部不入账。确认成功后行不可改动或撤销，可在银行结算和财务订单详情查看。
      </p>
    </FinanceDrawer>
  );
}

export function ImportCloseDrawer({
  detail,
  onClose,
  onDone,
  onRefresh,
}: {
  detail: FinanceImportBatchDetail;
  onClose: () => void;
  onDone: (updated: FinanceImportBatchDetail, message: string) => void;
  onRefresh: () => Promise<boolean>;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const hasPosts = detail.posted_count > 0;
  const voidCount = Math.max(0, detail.total_count - detail.posted_count);
  const canSubmit =
    detail.parse_status === "parsed" && !detail.closed_at && !detail.read_only;
  const title = hasPosts ? "关闭剩余未入账行" : "取消本批导入";
  const description = hasPosts ? "已入账回款不会被撤销或删除。" : "本批尚未入账，取消后全部行作废。";
  const actionLabel = hasPosts ? "确认关闭剩余" : "确认取消本批";

  async function submit() {
    if (busy || !canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await closeFinanceImportBatch(detail.id);
      const remaining = Math.max(0, updated.total_count - updated.posted_count);
      onDone(
        updated,
        updated.posted_count > 0
          ? `已关闭剩余 ${remaining} 行未入账明细`
          : `已取消本批，${remaining} 行未入账`,
      );
    } catch (caught) {
      setError(errorMessage(caught));
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 422)) {
        await onRefresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <FinanceDrawer
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={title}
      description={description}
      submitting={busy}
      footer={
        <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2">
          <ActionButton variant="secondary" size="lg" onClick={onClose} disabled={busy}>
            保持现状
          </ActionButton>
          <ActionButton size="lg" onClick={submit} disabled={busy || !canSubmit}>
            {busy ? "正在处理…" : canSubmit ? actionLabel : "批次已不可操作"}
          </ActionButton>
        </div>
      }
    >
      {error ? (
        <p
          role="alert"
          className="m-0 rounded-[6px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12px] leading-[18px] text-danger-deep"
        >
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-1.5 rounded-[8px] border border-border bg-surface-raised px-4 py-3.5 text-[13px] leading-5">
        <div className="flex items-start justify-between gap-3">
          <span className="text-muted-foreground">将作废</span>
          <b className="font-semibold text-foreground">{voidCount} 行未入账明细</b>
        </div>
        <div className="flex items-start justify-between gap-3">
          <span className="text-muted-foreground">保留</span>
          <b className="font-semibold text-foreground">{detail.posted_count} 行已入账回款</b>
        </div>
      </div>
      <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">
        {hasPosts
          ? "关闭后剩余行不可再匹配或确认；该批次记录保留，已入账回款仍可查看。"
          : "取消后本批关闭且不可恢复；需要时可重新上传，系统会创建新批次。"}
      </p>
    </FinanceDrawer>
  );
}
