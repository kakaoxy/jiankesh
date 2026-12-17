"use client";

import { Download, FileSpreadsheet, ShieldAlert, Upload } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { FINANCE_CARD_CLASS, FinancePill } from "@/components/custom/finance/finance-ui";
import type { FinanceImportBatchDetail } from "@/lib/api/finance";
import { cn } from "@/lib/utils";


export function ImportEmptyState({
  onDownloadTemplate,
  onUpload,
  downloading,
}: {
  onDownloadTemplate: () => void;
  onUpload: () => void;
  downloading: boolean;
}) {
  return (
    <section className={cn(FINANCE_CARD_CLASS, "px-6 py-12")}>
      <div className="mx-auto flex max-w-[560px] flex-col items-center text-center">
        <span
          aria-hidden="true"
          className="grid size-11 place-items-center rounded-[8px] bg-primary-soft text-primary-text"
        >
          <FileSpreadsheet className="size-5" />
        </span>
        <h2 className="mt-4 mb-0 text-[18px] leading-7 font-bold text-foreground">
          还没有回款导入批次
        </h2>
        <p className="mt-1.5 mb-0 text-[13px] leading-5 text-muted-foreground">
          下载五列模板，准备好银行对账单后，在上传前确认本批口径并上传 .xlsx。系统会显示模板五列原值、系统匹配订单和异常原因。
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <ActionButton variant="secondary" onClick={onDownloadTemplate} disabled={downloading}>
            <Download aria-hidden="true" />
            {downloading ? "正在生成…" : "下载银行对账模板"}
          </ActionButton>
          <ActionButton onClick={onUpload}>
            <Upload aria-hidden="true" />
            上传银行对账单
          </ActionButton>
        </div>
      </div>
    </section>
  );
}


export function ImportParsingState({
  detail,
  readOnly = false,
}: {
  detail: FinanceImportBatchDetail;
  readOnly?: boolean;
}) {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-[12px] border border-border bg-card px-[18px] py-4"
    >
      <span
        aria-hidden="true"
        className="size-[22px] shrink-0 animate-spin rounded-full border-[3px] border-surface border-t-primary"
      />
      <div className="min-w-0">
        <b className="block text-[14px] leading-5 font-semibold text-foreground">
          {readOnly
            ? `历史批次只读：${detail.file_name}（${detail.status_label}）`
            : `正在按“${detail.caliber_label}”口径解析并匹配：${detail.file_name}`}
        </b>
        <div className="mt-0.5 text-[12px] leading-[18px] text-muted-foreground">
          {readOnly
            ? "该批次不是当前最新批次，不会继续自动刷新；可查看其他批次，或重新上传形成新批次。"
            : "系统完整保留模板五列原值，并按“签单机构 + 主贷人姓名”匹配内部订单；未匹配、多候选、金额不符或格式错误的行逐行报异常。"}
        </div>
      </div>
    </div>
  );
}


export function ImportParseFailedState({
  detail,
  retrying,
  canRetry,
  onRetry,
}: {
  detail: FinanceImportBatchDetail;
  retrying: boolean;
  canRetry: boolean;
  onRetry: () => void;
}) {
  return (
    <section className={cn(FINANCE_CARD_CLASS, "px-6 py-6")}>
      <div className="flex flex-wrap items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-[8px] bg-pill-red text-pill-red-ink"
        >
          <ShieldAlert className="size-5" />
        </span>
        <div className="min-w-0 flex-1 basis-[320px]">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 text-[18px] leading-7 font-bold text-foreground">本批解析失败</h2>
            <FinancePill tone="red">解析失败</FinancePill>
          </div>
          <p className="mt-1 mb-0 text-[13px] leading-5 text-muted-foreground">
            {detail.parse_error || "文件解析失败，请检查模板后重试。"}
          </p>
          <p className="mt-1.5 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            批次 {detail.batch_no} · {detail.file_name} · {detail.caliber_label}口径 · 第 {detail.parse_attempt} 次解析
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <ActionButton onClick={onRetry} disabled={retrying || !canRetry}>
              {retrying ? "正在重新解析…" : "重新解析"}
            </ActionButton>
          </div>
          {!canRetry ? (
            <p className="mt-2 mb-0 text-[12px] leading-[18px] text-muted-foreground">
              历史批次只读，如需重新解析请重新上传形成新批次。
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
