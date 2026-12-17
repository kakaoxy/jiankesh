"use client";

import * as React from "react";
import { Paperclip } from "lucide-react";

import type { FinancePillTone } from "@/components/custom/finance/finance-ui";
import type { FinanceDueState } from "@/lib/api/finance";
import { cn } from "@/lib/utils";

/**
 * 幂等键：首次提交生成，同一表单内容重试复用；字段变化后由调用方重新生成。
 * 非安全上下文（如局域网 http 调试）可能没有 crypto.randomUUID，退化为时间戳+随机串。
 */
export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** 到期状态 → 胶囊色：已结清绿、逾期红、临期橙、待放款/未到期灰。 */
export const DUE_PILL_TONE: Record<FinanceDueState, FinancePillTone> = {
  settled: "green",
  over: "red",
  soon: "amber",
  pending: "grey",
  later: "grey",
};

export const CARD_PAD_CLASS = "px-5 py-[22px] min-[1101px]:px-6";

export const INLINE_LINK_CLASS =
  "inline-flex items-center gap-1 rounded-[4px] text-[13px] leading-[18px] font-semibold whitespace-nowrap text-primary-text underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";

export const FORM_LABEL_CLASS =
  "flex items-center justify-between gap-2 text-[13px] leading-[18px] font-semibold text-foreground";

export const FIELD_HINT_CLASS = "m-0 text-[12px] leading-[18px] text-muted-foreground";

export const FIELD_ERROR_CLASS =
  "m-0 text-[12px] leading-[18px] font-semibold text-danger-deep";

export const FORM_ERROR_CLASS =
  "flex items-start gap-2 rounded-[8px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12px] leading-[18px] font-medium text-danger-deep";

export const DRAWER_SUMMARY_CLASS =
  "flex items-start justify-between gap-3 rounded-[8px] border border-border bg-surface-raised px-4 py-3.5";

export const CHECK_ROW_CLASS =
  "flex items-center gap-2.5 rounded-[8px] border border-border bg-card px-3 py-2.5 text-[13px] leading-[18px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-focus";

/** 与后端 §5.5/§5.6 对齐：pdf/jpg/jpeg/png/webp，≤10MB。 */
export const VOUCHER_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp";
export const VOUCHER_MAX_BYTES = 10 * 1024 * 1024;
const VOUCHER_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "webp"];
const VOUCHER_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

/** 仅做前端即时提示，最终以后端 fieldErrors 为准。 */
export function validateVoucherFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  const extension = dot > 0 ? lower.slice(dot + 1) : "";
  if (!VOUCHER_EXTENSIONS.includes(extension)) return "仅支持 PDF/JPG/PNG/WebP 格式";
  if (file.size > VOUCHER_MAX_BYTES) return "文件不能超过 10MB";
  const mime = file.type.toLowerCase();
  if (mime && mime !== "application/octet-stream" && !VOUCHER_MIMES.includes(mime)) {
    return "仅支持 PDF/JPG/PNG/WebP 格式";
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DrawerSummary({
  title,
  subtitle,
  asideLabel,
  asideValue,
}: {
  title: React.ReactNode;
  subtitle: React.ReactNode;
  asideLabel: React.ReactNode;
  asideValue: React.ReactNode;
}) {
  return (
    <div className={DRAWER_SUMMARY_CLASS}>
      <div className="min-w-0 flex-1">
        <b className="block text-[14px] leading-5 font-semibold text-foreground">{title}</b>
        <p className="mt-0.5 mb-0 text-[12px] leading-[18px] text-muted-foreground">{subtitle}</p>
      </div>
      <div className="shrink-0 text-right">
        <span className="block text-[12px] leading-4 text-muted-foreground">{asideLabel}</span>
        <div className="mt-1 text-[16px] leading-[22px] font-bold whitespace-nowrap text-foreground tabular-nums">
          {asideValue}
        </div>
      </div>
    </div>
  );
}

/** 附件选择：未选时展示虚线选择框，已选时展示文件名与移除按钮。 */
export function VoucherField({
  label,
  file,
  error,
  disabled,
  emptyTitle,
  emptyHint,
  onChange,
}: {
  label: string;
  file: File | null;
  error?: string;
  disabled?: boolean;
  emptyTitle: string;
  emptyHint: string;
  onChange: (file: File | null) => void;
}) {
  const inputId = React.useId();
  const errorId = React.useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className={FORM_LABEL_CLASS}>
        <span>
          {label}{" "}
          <span className="ml-1 text-[12px] font-normal text-muted-foreground">选填</span>
        </span>
        <span className="text-[12px] leading-4 font-normal text-muted-foreground">
          PDF / JPG / PNG / WebP · ≤10MB
        </span>
      </div>
      {file ? (
        <div className="flex items-center gap-3 rounded-[8px] border border-border bg-surface-raised px-4 py-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-[6px] border border-border bg-card text-muted-foreground">
            <Paperclip aria-hidden="true" className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[13px] leading-[18px] font-semibold text-foreground">
              {file.name}
            </b>
            <span className="block text-[12px] leading-[18px] text-muted-foreground">
              {formatFileSize(file.size)} · 已选择
            </span>
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            disabled={disabled}
            className="inline-flex h-7 shrink-0 items-center rounded-[4px] px-2 text-[12px] leading-4 font-semibold text-primary-text underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-50"
          >
            移除
          </button>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          className={cn(
            "flex cursor-pointer items-center gap-3 rounded-[8px] border border-dashed border-border-hover bg-surface-raised px-4 py-3 transition-colors hover:border-primary-border focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary-focus",
            disabled && "cursor-not-allowed opacity-60",
          )}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-[6px] border border-border bg-card text-muted-foreground">
            <Paperclip aria-hidden="true" className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <b className="block text-[13px] leading-[18px] font-semibold text-foreground">
              {emptyTitle}
            </b>
            <span className="block text-[12px] leading-[18px] text-muted-foreground">
              {emptyHint}
            </span>
          </span>
          <span className="shrink-0 text-[12px] leading-4 font-semibold text-primary-text">
            选择文件
          </span>
          <input
            id={inputId}
            type="file"
            accept={VOUCHER_ACCEPT}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            className="sr-only"
            onChange={(event) => {
              const next = event.target.files?.[0] ?? null;
              event.target.value = "";
              if (next) onChange(next);
            }}
          />
        </label>
      )}
      {error ? (
        <p id={errorId} className={FIELD_ERROR_CLASS} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
