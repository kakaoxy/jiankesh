"use client";

import * as React from "react";
import { Search } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FINANCE_INPUT_CLASS,
  FINANCE_TEXTAREA_CLASS,
  FinanceDrawer,
} from "@/components/custom/finance/finance-ui";
import { ApiError } from "@/lib/api-client";
import {
  fetchFinanceImportCandidates,
  manualMatchFinanceImportRow,
  type FinanceImportBatchDetail,
  type FinanceImportCandidate,
  type FinanceImportRow,
} from "@/lib/api/finance";
import { formatAmount } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import {
  displayClient,
  formatImportWanFromYuan,
} from "./imports-shared";

export function ImportMatchDrawer({
  batch,
  row,
  onClose,
  onMatched,
  onRefresh,
}: {
  batch: FinanceImportBatchDetail;
  row: FinanceImportRow;
  onClose: () => void;
  onMatched: (detail: FinanceImportBatchDetail, candidate: FinanceImportCandidate) => void;
  onRefresh: () => Promise<boolean>;
}) {
  const searchId = React.useId();
  const reasonId = React.useId();
  const hintId = `${reasonId}-hint`;
  const [query, setQuery] = React.useState("");
  const [reloadKey, setReloadKey] = React.useState(0);
  const [items, setItems] = React.useState<FinanceImportCandidate[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [reason, setReason] = React.useState("");
  const [reasonError, setReasonError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const canSubmit =
    batch.parse_status === "parsed" &&
    !batch.closed_at &&
    !batch.read_only &&
    row.can_manual_match;

  React.useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        setLoading(true);
        setLoadError(null);
        fetchFinanceImportCandidates(batch.id, query.trim() || undefined)
          .then((response) => {
            if (cancelled) return;
            setItems(response.items);
            setSelectedId((current) =>
              current !== null &&
              !response.items.some((item) => item.finance_order_id === current)
                ? null
                : current,
            );
          })
          .catch((caught: unknown) => {
            if (cancelled) return;
            setItems([]);
            setSelectedId(null);
            setLoadError(caught instanceof ApiError ? caught.message : "候选订单加载失败，请重试。");
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
      },
      query.trim() ? 220 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [batch.id, query, reloadKey]);

  const selected = items.find((item) => item.finance_order_id === selectedId) ?? null;

  async function submit() {
    if (submitting || !canSubmit || !selected) return;
    const chosen = selected;
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError("请填写人工匹配原因。");
      return;
    }
    if (trimmed.length > 200) {
      setReasonError("人工匹配原因不能超过 200 字。");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    setReasonError(null);
    try {
      const updated = await manualMatchFinanceImportRow(batch.id, row.id, {
        finance_order_id: chosen.finance_order_id,
        reason: trimmed,
      });
      onMatched(updated, chosen);
    } catch (caught) {
      if (caught instanceof ApiError) {
        const fields = caught.fieldErrors ?? {};
        setReasonError(fields.reason ?? null);
        setFormError(fields.finance_order_id ?? null);
        if (!fields.finance_order_id && !fields.reason) setFormError(caught.message);
        if (caught.status === 409) await onRefresh();
      } else {
        setFormError("网络异常，请稍后重试。");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FinanceDrawer
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="人工匹配订单"
      description={`对账行 #${row.row_no} · ${displayClient(row)} · 本批${batch.caliber_label}口径 · 结算金额 ${row.settlement_amount ? formatAmount(row.settlement_amount) : (row.raw_settlement_amount ?? "—")} 积分 · 回款日期 ${row.received_date ?? row.raw_received_date ?? "—"}`}
      submitting={submitting}
      footer={
        <>
          <ActionButton variant="secondary" size="lg" onClick={onClose} disabled={submitting}>
            取消
          </ActionButton>
          <ActionButton
            size="lg"
            onClick={submit}
            disabled={submitting || !canSubmit || !selected || !reason.trim()}
          >
            {submitting ? "正在匹配…" : "确认人工匹配"}
          </ActionButton>
        </>
      }
    >
      <div className="flex flex-col gap-1.5 rounded-[8px] border border-border bg-surface-raised px-4 py-3.5">
        <div className="flex items-start justify-between gap-3 text-[13px] leading-5">
          <span className="shrink-0 text-muted-foreground">模板原文</span>
          <b className="text-right font-semibold text-foreground">
            <span className="whitespace-pre-wrap">{displayClient(row)}</span> ·{" "}
            <span className="whitespace-pre-wrap">
              {row.raw_branch_name?.trim() ? row.raw_branch_name : (row.branch_name ?? "—")}
            </span>
          </b>
        </div>
        <div className="flex items-start justify-between gap-3 text-[13px] leading-5">
          <span className="shrink-0 text-muted-foreground">当前问题</span>
          <b className="max-w-[330px] text-right font-semibold text-foreground">
            {row.exception_message ?? "—"}
          </b>
        </div>
      </div>

      {formError ? (
        <p
          role="alert"
          className="m-0 rounded-[6px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12px] leading-[18px] text-danger-deep"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={searchId} className="text-[13px] leading-[18px] font-semibold text-foreground">
          搜索本批口径下已放款且有未结项的财务订单
        </label>
        <span className="relative flex items-center">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
          />
          <input
            id={searchId}
            type="search"
            value={query}
            maxLength={64}
            disabled={submitting}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedId(null);
              setFormError(null);
            }}
            placeholder="订单号 / 主贷人 / 机构"
            className={cn(FINANCE_INPUT_CLASS, "pl-8")}
          />
        </span>
      </div>

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[14px] leading-5 font-bold text-foreground">选择要匹配的订单</span>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            仅展示已放款且本批{batch.caliber_label}口径仍有未结项的订单
          </span>
        </div>
        <div
          className="mt-2.5 flex max-h-[280px] flex-col gap-2 overflow-y-auto"
          role="group"
          aria-label="可匹配的财务订单"
        >
          {loading ? (
            <p className="m-0 rounded-[8px] border border-dashed border-border bg-surface-raised px-3 py-2.5 text-[13px] leading-[18px] text-muted-foreground">
              正在加载可匹配订单…
            </p>
          ) : loadError ? (
            <div className="flex items-center justify-between gap-2 rounded-[8px] border border-border bg-surface-raised px-3 py-2.5 text-[13px] leading-[18px] text-muted-foreground">
              <span>{loadError}</span>
              <ActionButton
                variant="secondary"
                size="xs"
                onClick={() => setReloadKey((value) => value + 1)}
              >
                重试
              </ActionButton>
            </div>
          ) : items.length === 0 ? (
            <p className="m-0 rounded-[8px] border border-dashed border-border bg-surface-raised px-3 py-2.5 text-[13px] leading-[18px] text-muted-foreground">
              未找到本批{batch.caliber_label}口径下仍有未结项的可选订单，请调整搜索条件。
            </p>
          ) : (
            items.map((item) => {
              const active = selectedId === item.finance_order_id;
              return (
                <button
                  key={item.finance_order_id}
                  type="button"
                  aria-pressed={active}
                  disabled={submitting}
                  onClick={() => {
                    setSelectedId(item.finance_order_id);
                    setFormError(null);
                  }}
                  className={cn(
                    "flex w-full items-start gap-2.5 rounded-[8px] border bg-card px-3 py-2.5 text-left disabled:cursor-not-allowed",
                    active
                      ? "border-primary-border bg-primary-soft"
                      : "border-border hover:border-border-hover hover:bg-surface-hover",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border",
                      active
                        ? "border-primary bg-card after:size-2 after:rounded-full after:bg-primary after:content-['']"
                        : "border-border-hover bg-card",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <b className="block text-[13px] leading-[18px] font-semibold break-words text-foreground">
                      {item.finance_no} · {item.client_name ?? "—"} · {item.institution_name}
                    </b>
                    <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
                      放款商贷额 {formatImportWanFromYuan(item.loan_amount)} · {batch.caliber_label}
                      未结 1 项 · 合计 {formatAmount(item.item_outstanding)} 积分
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={reasonId} className="flex items-center gap-1.5 text-[13px] leading-[18px] font-semibold text-foreground">
          人工匹配原因
          <span className="text-[12px] font-semibold text-primary-text">必填</span>
        </label>
        <textarea
          id={reasonId}
          maxLength={200}
          value={reason}
          disabled={submitting}
          aria-required="true"
          aria-invalid={Boolean(reasonError)}
          aria-describedby={reasonError ? `${reasonId}-error` : hintId}
          onChange={(event) => {
            setReason(event.target.value);
            setReasonError(null);
            setFormError(null);
          }}
          placeholder="例如：同名订单两张，已核对放款金额与银行回单，确认是这一笔。"
          className={cn(
            FINANCE_TEXTAREA_CLASS,
            reasonError && "border-danger focus:border-danger focus:ring-danger/20",
          )}
        />
        {reasonError ? (
          <p id={`${reasonId}-error`} role="alert" className="m-0 text-[12px] leading-[18px] text-danger-deep">
            {reasonError}
          </p>
        ) : (
          <span id={hintId} className="text-[12px] leading-[18px] text-muted-foreground">
            {reason.length}/200 字 · 原因与操作人写入审计，原始模板值不改写
          </span>
        )}
      </div>

      <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">
        人工匹配只改变本行指向的财务订单，不会改变本批已确认的{batch.caliber_label}口径；匹配后仍按该口径重新校验未结项合计，金额不符的继续留在异常中，不能进入确认。
      </p>
      {!canSubmit ? (
        <p role="status" className="m-0 text-[12px] leading-[18px] text-danger-deep">
          当前批次或明细已不可人工匹配，请关闭抽屉后刷新查看。
        </p>
      ) : null}
    </FinanceDrawer>
  );
}
