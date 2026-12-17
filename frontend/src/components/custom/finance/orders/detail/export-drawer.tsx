"use client";

import * as React from "react";
import { Download } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { FinanceDrawer } from "@/components/custom/finance/finance-ui";
import {
  FINANCE_EXPORT_COL_COUNT,
  FINANCE_EXPORT_GROUPS,
} from "@/components/custom/finance/order-shared";
import { useToast } from "@/components/custom/toast";
import {
  ApiError,
  fetchFinanceOrderExport,
  saveBlob,
  type FinanceOrderDetailResponse,
} from "@/lib/api/finance";
import { compactDateShanghai } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import { FORM_ERROR_CLASS } from "./shared";

type Props = {
  detail: FinanceOrderDetailResponse;
  onClose: () => void;
  onSuccess: (filename: string) => void;
};

export function ExportDrawer({ detail, onClose, onSuccess }: Props) {
  const { toast } = useToast();
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const displayFilename = `${detail.finance_no}_订单明细_${compactDateShanghai()}.xlsx`;

  async function handleExport() {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const result = await fetchFinanceOrderExport(detail.id);
      const filename = result.filename || displayFilename;
      saveBlob(result.blob, filename);
      onSuccess(filename);
    } catch (caught) {
      const message =
        caught instanceof ApiError ? caught.message : "网络异常，请稍后重试。";
      setError(message);
      toast({ title: "导出失败", description: message, variant: "error" });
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
      title="导出订单明细"
      description="生成 Excel 工作簿（.xlsx），每张财务订单一行的汇总表，与财务订单总览导出字段一致。"
      submitting={submitting}
      footer={
        <>
          <ActionButton
            variant="secondary"
            size="lg"
            onClick={onClose}
            disabled={submitting}
          >
            取消
          </ActionButton>
          <ActionButton size="lg" onClick={handleExport} disabled={submitting}>
            <Download aria-hidden="true" />
            {submitting ? "正在导出…" : "导出 Excel"}
          </ActionButton>
        </>
      }
    >
      <div className="flex items-start justify-between gap-3 rounded-[8px] border border-border bg-surface-raised px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <b className="block text-[14px] leading-5 font-semibold text-foreground">
            {detail.finance_no} · {detail.client_name || "—"}
          </b>
          <p className="mt-0.5 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            本单 · {detail.status_label} ·{" "}
            {detail.advance_subsidy ? "已标记垫付补贴" : "未标记垫付补贴"}
          </p>
        </div>
        <div className="min-w-0 max-w-[58%] shrink-0 text-right">
          <span className="block text-[12px] leading-4 text-muted-foreground">文件名</span>
          <div className="mt-1 text-[12px] leading-[18px] font-semibold break-all text-foreground">
            {displayFilename}
          </div>
        </div>
      </div>

      {error ? (
        <p className={FORM_ERROR_CLASS} role="alert">
          {error}
        </p>
      ) : null}

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[13px] leading-[18px] font-bold text-foreground">
            导出字段 · 固定 {FINANCE_EXPORT_COL_COUNT} 列
          </span>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            含成本金额与成本备注（元）
          </span>
        </div>
        <div className="mt-2.5 flex flex-col gap-2.5">
          {FINANCE_EXPORT_GROUPS.map((group) => {
            const isCost = group.name.includes("成本");
            return (
              <div
                key={group.name}
                className="rounded-[8px] border border-border bg-surface-raised px-3.5 py-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <b className="text-[12px] leading-[18px] font-semibold text-foreground">
                    {group.name}
                  </b>
                  <span className="text-[12px] leading-4 text-muted-foreground tabular-nums">
                    {group.cols.length} 列
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {group.cols.map((col) => (
                    <span
                      key={col}
                      className={cn(
                        "inline-flex items-center rounded-[4px] border bg-card px-2 py-[3px] text-[12px] leading-4",
                        isCost
                          ? "border-primary-border text-primary-text"
                          : "border-border text-muted-foreground",
                      )}
                    >
                      {col}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-[8px] border border-border bg-surface-raised px-4 py-3 text-[12px] leading-[18px] text-muted-foreground">
        <b className="font-semibold text-foreground">口径提示：</b>
        订单信息、对银行应收、对员工应付（含是否垫付、垫付补贴）与成本字段（成本金额、成本备注）。应收应付及补贴列以积分列示（1 元 = 1 积分，数值不变）；放款商贷额以万元列示，成本金额仍以元列示。成本字段取自签单确认「政策与成本」，仅随订单导出显示，不计入本单应收应付、不冲减余额。完整收款/付款流水请在订单详情内查看。
      </div>
    </FinanceDrawer>
  );
}
