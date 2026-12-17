"use client";

import * as React from "react";
import { Download, FileSpreadsheet, Upload, X } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FinanceDrawer,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import { ApiError } from "@/lib/api-client";
import type { FinanceImportCaliber } from "@/lib/api/finance";
import { cn } from "@/lib/utils";

import {
  CALIBER_OPTIONS,
  formatImportFileSize,
  validateImportExcelFile,
} from "./imports-shared";

const TEMPLATE_COLUMNS = [
  ["主贷人名字", "必填 · 文本"],
  ["商贷金额", "必填 · 元"],
  ["结算金额", "必填 · 元"],
  ["银行支行", "必填 · 文本"],
  ["回款日期", "必填 · 日期"],
] as const;

function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "网络异常，请稍后重试。";
}

function SummaryLine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 text-[13px] leading-5">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <b className="text-right font-semibold text-foreground">{children}</b>
    </div>
  );
}

export function ImportTemplateDrawer({
  onClose,
  onDownload,
}: {
  onClose: () => void;
  onDownload: () => Promise<void>;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleDownload() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDownload();
    } catch (caught) {
      setError(messageOf(caught));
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
      title="回款导入模板"
      description="第一张工作表只有以下五列；口径不写入模板，另附「填写说明」工作表。"
      submitting={busy}
      footer={
        <>
          <ActionButton variant="secondary" size="lg" onClick={onClose} disabled={busy}>
            取消
          </ActionButton>
          <ActionButton size="lg" onClick={handleDownload} disabled={busy}>
            <Download aria-hidden="true" />
            {busy ? "正在生成…" : "下载模板"}
          </ActionButton>
        </>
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
      <div className="grid grid-cols-2 gap-2 min-[500px]:grid-cols-5">
        {TEMPLATE_COLUMNS.map(([name, hint]) => (
          <div
            key={name}
            className="min-w-0 rounded-[8px] border border-border bg-surface-raised px-2.5 py-2.5"
          >
            <b className="block text-[13px] leading-[18px] font-semibold text-foreground">{name}</b>
            <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
              {hint}
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5 rounded-[8px] border border-border bg-surface-raised px-4 py-3.5">
        <SummaryLine label="文件格式">.xlsx，仅第一张工作表</SummaryLine>
        <SummaryLine label="文件限制">≤ 10 MB、≤ 2000 条非空数据行</SummaryLine>
        <SummaryLine label="金额单位">人民币元，最多 2 位小数（1 元 = 1 积分）</SummaryLine>
        <SummaryLine label="日期格式">Excel 日期或 YYYY-MM-DD，不得晚于今天</SummaryLine>
      </div>
      <div>
        <div className="flex items-center justify-between gap-3 text-[14px] leading-5 font-bold text-foreground">
          填写说明
        </div>
        <ul className="mt-2 mb-0 flex list-disc flex-col gap-1.5 pl-[18px] text-[13px] leading-[24px] text-muted-foreground">
          <li>
            <b className="font-semibold text-foreground">主贷人名字</b>
            与订单主贷人精确匹配，不做模糊、脱敏或别名匹配。
          </li>
          <li>
            <b className="font-semibold text-foreground">银行支行</b>
            填机构全称或机构名；重名机构须能唯一解析，否则进入异常。
          </li>
          <li>
            <b className="font-semibold text-foreground">商贷金额</b>
            填放款商贷额，只作辅助校验，不用来打破重名歧义。
          </li>
          <li>
            <b className="font-semibold text-foreground">结算金额</b>
            必须恰好等于本批已确认口径的未结项合计；整批统一、不拆项、不自动分配。
          </li>
          <li>
            <b className="font-semibold text-foreground">本批口径</b>
            在上传前从对公、对私、对公补贴、阶段政策、特别政策中五选一，整批通用且上传后不可更改；系统不提供导入后逐行选择。
          </li>
          <li>上传统一使用本模板；额外列忽略，缺少或重复必需列则整文件解析失败。</li>
        </ul>
      </div>
      <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">
        下载后的模板不含示例数据；请勿在表头外新增合并单元格或修改必需列名称。
      </p>
    </FinanceDrawer>
  );
}

export function ImportUploadDrawer({
  onClose,
  onSubmit,
  maxFileBytes,
  maxRows,
}: {
  onClose: () => void;
  onSubmit: (caliber: FinanceImportCaliber, file: File) => Promise<void>;
  maxFileBytes: number;
  maxRows: number;
}) {
  const inputId = React.useId();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [caliber, setCaliber] = React.useState<FinanceImportCaliber | null>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);

  const selected = CALIBER_OPTIONS.find((option) => option.value === caliber) ?? null;
  const limitMb = Math.round(maxFileBytes / (1024 * 1024));

  function chooseFile(next: File | null) {
    if (!next) {
      setFile(null);
      return;
    }
    const message = validateImportExcelFile(next, maxFileBytes);
    if (message) {
      setFileError(message);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setFile(next);
    setFileError(null);
    setFormError(null);
  }

  async function submit() {
    if (busy) return;
    if (!caliber) {
      setFormError("请先选择本批回款口径。");
      return;
    }
    if (!file) {
      setFileError("请选择要上传的 .xlsx 文件。");
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await onSubmit(caliber, file);
    } catch (caught) {
      if (caught instanceof ApiError) {
        const fileMessage = caught.fieldErrors?.file ?? null;
        setFileError(fileMessage);
        setFormError(
          caught.fieldErrors?.caliber ??
            (fileMessage ? null : caught.message),
        );
      } else {
        setFormError("网络异常，请稍后重试。");
      }
    } finally {
      setBusy(false);
    }
  }

  const hint = selected
    ? `已选「${selected.label}」：整批所有行只按${selected.label}未结项核对，上传后不可更改。`
    : "请先从五类中选择一种本批口径；未确认口径不能开始解析，上传后不可更改。";
  const buttonLabel = busy
    ? "正在上传…"
    : !caliber
      ? "请先选择本批口径"
      : !file
        ? "请选择 .xlsx 文件"
        : "开始解析";

  return (
    <FinanceDrawer
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="上传银行对账单"
      description="先确认本批口径，再选择文件；上传后整批固定使用该口径，不逐行选择、不切换。"
      submitting={busy}
      footer={
        <>
          <ActionButton variant="secondary" size="lg" onClick={onClose} disabled={busy}>
            取消
          </ActionButton>
          <ActionButton size="lg" onClick={submit} disabled={busy || !caliber || !file}>
            {buttonLabel}
          </ActionButton>
        </>
      }
    >
      <div>
        <div className="flex items-center justify-between gap-3">
          <div className="text-[14px] leading-5 font-bold text-foreground">
            1. 确认本批回款口径
          </div>
          <span className="text-[12px] leading-4 font-semibold text-primary-text">必选</span>
        </div>
        <div
          className="mt-2.5 grid grid-cols-3 gap-2 max-[640px]:grid-cols-1"
          role="group"
          aria-label="本批回款口径"
        >
          {CALIBER_OPTIONS.map((option) => {
            const active = caliber === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setCaliber(option.value);
                  setFormError(null);
                }}
                disabled={busy}
                className={cn(
                  "flex w-full min-w-0 items-start gap-2 rounded-[8px] border px-2 py-2.5 text-left disabled:cursor-not-allowed",
                  active
                    ? "border-primary-border bg-primary-soft"
                    : "border-border bg-card hover:border-border-hover hover:bg-surface-hover",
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
                  <b className="block text-[14px] leading-5 font-semibold text-foreground">
                    {option.label}
                  </b>
                  <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
                    {option.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <p
          className={cn(
            "mt-2 mb-0 text-[12px] leading-[18px]",
            selected ? "text-muted-foreground" : "text-primary-text",
          )}
        >
          {hint}
        </p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3">
          <div className="text-[14px] leading-5 font-bold text-foreground">2. 选择导入文件</div>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            仅 .xlsx · ≤ {limitMb} MB · ≤ {maxRows} 行
          </span>
        </div>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".xlsx"
          className="sr-only"
          aria-invalid={Boolean(fileError)}
          aria-describedby={fileError ? `${inputId}-error` : undefined}
          onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-describedby={fileError ? `${inputId}-error` : undefined}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            chooseFile(event.dataTransfer.files?.[0] ?? null);
          }}
          disabled={busy}
          className={cn(
            "mt-2.5 flex w-full flex-col items-center gap-1.5 rounded-[12px] border border-dashed bg-surface-raised px-4 py-6 text-center disabled:cursor-not-allowed",
            dragging ? "border-primary-border bg-primary-soft" : "border-border-hover",
          )}
        >
          <span
            aria-hidden="true"
            className="mb-0.5 grid size-[42px] place-items-center rounded-[8px] border border-border bg-card text-primary-text"
          >
            <Upload className="size-5" />
          </span>
          <b className="text-[14px] leading-5 font-semibold text-foreground">
            把 .xlsx 文件拖到这里
          </b>
          <span className="max-w-[420px] text-[12px] leading-[18px] text-muted-foreground">
            或选择本机文件。模板五列全部读入，匹配结果与异常都在导入明细中显示。
          </span>
        </button>
        {fileError ? (
          <p
            id={`${inputId}-error`}
            role="alert"
            className="mt-2 mb-0 text-[12px] leading-[18px] text-danger-deep"
          >
            {fileError}
          </p>
        ) : null}
        {file ? (
          <div className="mt-3.5 flex items-center gap-2.5 rounded-[8px] border border-primary-border bg-primary-soft px-3 py-2.5 text-[13px] leading-[18px]">
            <FileSpreadsheet aria-hidden="true" className="size-4 shrink-0 text-primary-text" />
            <span className="min-w-0 flex-1">
              <b className="block font-semibold break-all text-foreground">{file.name}</b>
              <span className="mt-0.5 block text-[12px] text-muted-foreground">
                {formatImportFileSize(file.size)} · 已选择
              </span>
            </span>
            <FinancePill tone="green">已选择</FinancePill>
            <button
              type="button"
              aria-label="移除已选文件"
              onClick={() => {
                setFile(null);
                if (inputRef.current) inputRef.current.value = "";
              }}
              className="grid size-11 shrink-0 place-items-center rounded-[4px] text-muted-foreground hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        ) : null}
      </div>

      {formError ? (
        <p
          role="alert"
          className="m-0 rounded-[6px] border border-danger/30 bg-danger-soft px-3 py-2 text-[12px] leading-[18px] text-danger-deep"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5 rounded-[8px] border border-border bg-surface-raised px-4 py-3.5">
        <SummaryLine label="本批确认口径">
          {selected ? `${selected.label} · 整批统一且上传后不可更改` : "待选择（必选）"}
        </SummaryLine>
        <SummaryLine label="导入后系统会做什么">
          解析五列 → 显示全部原值 → 匹配订单 → 逐行标记异常
        </SummaryLine>
        <SummaryLine label="不会做什么">不在导入后选口径、不自动入账、不拆项</SummaryLine>
      </div>
      <p className="m-0 text-[12px] leading-[18px] text-muted-foreground">
        上传会创建真实导入批次；解析、匹配在后台执行，结果会自动出现在本页。
      </p>
    </FinanceDrawer>
  );
}
