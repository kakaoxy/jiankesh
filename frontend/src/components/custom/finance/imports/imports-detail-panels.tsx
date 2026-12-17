"use client";

import * as React from "react";
import {
  CheckCircle2,
  Clock3,
  Download,
  FileSpreadsheet,
  FileText,
  Paperclip,
  ShieldAlert,
  TriangleAlert,
  Upload,
} from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FINANCE_CARD_CLASS,
  FinanceFooterNote,
  FinanceKpiCard,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import type {
  FinanceImportBatchDetail,
  FinanceImportBatchSummary,
  FinanceImportListResponse,
  FinanceImportRow,
} from "@/lib/api/finance";
import { formatAmount, formatDateTime } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import {
  BATCH_STATUS_TONE,
  caliberSeal,
  candidateHint,
  displayBranch,
  displayClient,
  displayDate,
  displayLoanAmount,
  displaySettlementAmount,
  formatImportFileSize,
  validateImportVoucherFile,
} from "./imports-shared";

const FORMAT_ERROR_CODES = new Set([
  "client_invalid",
  "loan_amount_invalid",
  "settlement_amount_invalid",
  "date_invalid",
  "date_future",
]);

const FLOW_BASE =
  "flex min-w-0 items-start gap-2.5 rounded-[12px] border border-border bg-card px-4 py-3.5";

function FlowStep({
  no,
  title,
  subtitle,
  state,
}: {
  no: number;
  title: string;
  subtitle: string;
  state: "pending" | "on" | "done";
}) {
  return (
    <li
      className={cn(
        FLOW_BASE,
        state === "done" && "border-pill-green-bg",
        state === "on" && "border-primary-border bg-primary-soft",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-[26px] shrink-0 place-items-center rounded-full text-[12px] font-bold",
          state === "done" && "bg-pill-green text-pill-green-ink",
          state === "on" && "bg-primary text-primary-foreground",
          state === "pending" && "bg-surface text-muted-foreground",
        )}
      >
        {no}
      </span>
      <div className="min-w-0">
        <b className="block text-[13px] leading-[18px] font-semibold text-foreground">{title}</b>
        <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
          {subtitle}
        </span>
      </div>
    </li>
  );
}

export function ImportFlowSteps({ detail }: { detail: FinanceImportBatchDetail | null }) {
  let step1: "pending" | "on" | "done" = "pending";
  let step2: "pending" | "on" | "done" = "pending";
  let step3: "pending" | "on" | "done" = "pending";
  let step4: "pending" | "on" | "done" = "pending";
  let first = "先确认本批口径，再上传 .xlsx";
  let second = "解析后匹配系统订单";
  let third = "核对五列原值与异常";
  let fourth = "财务确认后整项结清并留审计";

  if (!detail) {
    step1 = "on";
  } else if (detail.parse_status === "pending" || detail.parse_status === "parsing") {
    step1 = "on";
    first = `${detail.caliber_label} · ${detail.file_name} · 正在解析`;
  } else if (detail.parse_status === "failed") {
    step1 = "done";
    first = `${detail.caliber_label} · ${detail.file_name} · 解析失败`;
  } else {
    step1 = "done";
    first = `${detail.caliber_label} · ${detail.file_name} · 已解析 ${detail.total_count} 行`;
    step2 = "done";
    second = `${detail.matched_row_count} 行匹配到订单 · ${detail.unmatched_row_count} 行未匹配`;
    if (detail.closed_at) {
      step3 = "done";
      step4 = detail.posted_count > 0 ? "done" : "pending";
      third = "已关闭";
    } else {
      step3 = detail.confirm_count > 0 || detail.exception_count > 0 ? "on" : "pending";
      third =
        detail.confirm_count > 0
          ? `${detail.caliber_label}口径 · ${detail.confirm_count} 行金额相符待确认`
          : detail.exception_count > 0
            ? `${detail.exception_count} 行异常待处理`
            : "无待确认行";
      step4 = detail.posted_count > 0 ? "on" : "pending";
    }
    if (detail.posted_count > 0) fourth = `已入账 ${detail.posted_count} 行`;
  }
  return (
    <ol
      className="m-0 grid list-none grid-cols-4 gap-3 p-0 max-[960px]:grid-cols-2 max-[640px]:grid-cols-1"
      aria-label="回款导入步骤"
    >
      <FlowStep no={1} title="确认口径并上传" subtitle={first} state={step1} />
      <FlowStep no={2} title="匹配系统订单" subtitle={second} state={step2} />
      <FlowStep no={3} title="核对全部字段与异常" subtitle={third} state={step3} />
      <FlowStep no={4} title="确认入账" subtitle={fourth} state={step4} />
    </ol>
  );
}

export function ImportKpis({ detail }: { detail: FinanceImportBatchDetail }) {
  const exceptionFooter = detail.closed_at
    ? detail.posted_count > 0
      ? "未入账行已作废；已入账回款仍保留"
      : "本批未入账，全部明细已作废"
    : detail.exception_count > 0
      ? "未匹配、多候选、金额不符等，不进入本次入账"
      : "当前没有异常行";
  return (
    <section
      className="grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[640px]:grid-cols-1"
      aria-label="本批对账概览"
    >
      <FinanceKpiCard
        label="导入明细"
        value={detail.total_count}
        unit="行"
        icon={<FileText aria-hidden="true" />}
        footer={
          <div className="text-[13px] leading-[18px] text-muted-foreground">
            批次 {detail.batch_no} · {formatImportFileSize(detail.file_size)}
          </div>
        }
      />
      <FinanceKpiCard
        label="已匹配订单"
        value={detail.matched_row_count}
        unit={`行 · ${detail.matched_order_count} 张订单`}
        icon={<CheckCircle2 aria-hidden="true" />}
        tone="blue"
        footer={
          <div className="text-[13px] leading-[18px] text-muted-foreground">
            按签单机构 + 主贷人姓名匹配；{detail.ready_count} 行金额相符
          </div>
        }
      />
      <FinanceKpiCard
        label="异常行"
        value={detail.exception_count}
        unit="行"
        icon={<TriangleAlert aria-hidden="true" />}
        tone="red"
        valueTone="red"
        footer={
          <div className="text-[13px] leading-[18px] text-muted-foreground">{exceptionFooter}</div>
        }
      />
      <FinanceKpiCard
        label="本次可确认"
        value={formatAmount(detail.confirm_total)}
        unit="积分"
        icon={<Clock3 aria-hidden="true" />}
        tone="amber"
        footer={
          <div className="text-[13px] leading-[18px] text-muted-foreground">
            <b className="font-semibold text-foreground">{detail.caliber_label}口径</b> ·{" "}
            <b className="font-semibold text-foreground">{detail.confirm_count}</b> 行金额相符
          </div>
        }
      />
    </section>
  );
}

export function ImportBatchCard({
  detail,
  voucherBusy,
  onUploadVoucher,
}: {
  detail: FinanceImportBatchDetail;
  voucherBusy: boolean;
  onUploadVoucher: (file: File) => void;
}) {
  const { toast } = useToast();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const canEditVoucher = !detail.read_only && detail.parse_status === "parsed";
  const seal = caliberSeal(detail.caliber);
  return (
    <section className={FINANCE_CARD_CLASS} aria-labelledby="import-batch-title">
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <h2 id="import-batch-title" className="m-0 text-[18px] leading-7 font-bold text-foreground">
            对账文件与批次
          </h2>
          <p className="mt-1 mb-0 text-[13px] leading-[18px] text-muted-foreground">
            本批口径在导入前确认，随批次固定并留痕；解析只负责显示原值与匹配订单，财务确认结算项前不会入账。
          </p>
        </div>
        <FinancePill tone={BATCH_STATUS_TONE[detail.status]}>{detail.status_label}</FinancePill>
      </div>
      <div className="px-6 pt-4 pb-[22px]">
        <div className="flex flex-wrap items-center gap-3.5 rounded-[8px] border border-border bg-surface-raised px-4 py-3.5">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-[8px] bg-foreground text-[14px] leading-5 font-bold text-background"
          >
            {seal}
          </span>
          <div className="min-w-0 flex-1 basis-[420px]">
            <b className="block text-[15px] leading-[22px] font-bold text-foreground">
              本批已确认口径：{detail.caliber_label}
            </b>
            <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
              上传前确认，整批所有行只按{detail.caliber_label}口径核对；导入后不逐行选择、不切换口径。如需另一口径，请另起新批次上传。
            </span>
          </div>
          <FinancePill tone="grey">口径随批次固定</FinancePill>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-3">
          <span className="flex flex-wrap items-center gap-2 rounded-[8px] border border-border bg-surface-raised px-3 py-2 text-[13px] leading-[18px]">
            <FileSpreadsheet aria-hidden="true" className="size-4 shrink-0 text-primary-text" />
            <b className="font-semibold break-all text-foreground">{detail.file_name}</b>
            <span className="text-muted-foreground">
              · {formatImportFileSize(detail.file_size)} · {detail.total_count} 行 ·{" "}
              {detail.uploaded_by_name ?? "—"} 上传
            </span>
          </span>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            上传时间 {formatDateTime(detail.uploaded_at)}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <FinancePill tone="grey">批次凭证：{detail.voucher_name ?? "未上传"}</FinancePill>
          <ActionButton
            variant="secondary"
            size="sm"
            disabled={!canEditVoucher || voucherBusy}
            onClick={() => inputRef.current?.click()}
          >
            <Paperclip aria-hidden="true" />
            {voucherBusy ? "正在上传…" : detail.voucher_name ? "替换凭证" : "上传批次凭证"}
          </ActionButton>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              const message = validateImportVoucherFile(file);
              if (message) {
                toast({ title: "凭证不符合要求", description: message, variant: "error" });
                return;
              }
              onUploadVoucher(file);
            }}
          />
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            选填。凭证挂在批次上，不要求到账账户，也不要求逐行上传。
          </span>
        </div>
      </div>
    </section>
  );
}

const TH_CLASS =
  "sticky top-0 z-[2] border-b border-border bg-surface-raised px-2 py-2.5 text-left align-middle text-[12px] leading-4 font-semibold tracking-[0.04em] text-muted-foreground";
const TD_CLASS = "border-b border-divider-soft px-2 py-2.5 align-middle";

export function ImportDetailTable({
  detail,
  downloadingErrors,
  onDownloadErrors,
  onMatch,
}: {
  detail: FinanceImportBatchDetail;
  downloadingErrors: boolean;
  onDownloadErrors: () => void;
  onMatch: (row: FinanceImportRow) => void;
}) {
  return (
    <section className={FINANCE_CARD_CLASS} aria-labelledby="import-detail-title">
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <h2 id="import-detail-title" className="m-0 text-[18px] leading-7 font-bold text-foreground">
            导入明细
          </h2>
          <p className="mt-1 mb-0 max-w-[860px] text-[13px] leading-[18px] text-muted-foreground">
            完整显示导入表的五列原值（主贷人名字、商贷金额、结算金额、银行支行、回款日期）及系统匹配订单。每行按本批{" "}
            <b className="font-semibold text-foreground">{detail.caliber_label}口径</b>{" "}
            的未结项整项校验；未匹配、多候选、金额不符等列为异常。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FinancePill tone="grey">{detail.total_count} 行导入原值</FinancePill>
          {detail.exception_count > 0 ? (
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={onDownloadErrors}
              disabled={downloadingErrors}
            >
              <Download aria-hidden="true" />
              {downloadingErrors ? "正在生成…" : `下载异常明细（${detail.exception_count}）`}
            </ActionButton>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-3.5 pb-3 text-[13px] leading-[18px] text-muted-foreground">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2">
          <b className="font-semibold text-foreground">
            本批统一按「{detail.caliber_label}」口径核对
          </b>
          <span>
            口径在上传前已确认，不是逐行选口径；结算金额须恰好等于本批口径未结项合计，整项结清、不拆项、不自动分配。
          </span>
        </div>
        <FinancePill tone="grey">导入五列全显示</FinancePill>
      </div>
      <div className="max-h-[620px] max-w-full overflow-auto border-t border-divider-soft">
        <table
          className="w-full min-w-[1080px] table-fixed border-separate border-spacing-0 text-left text-[13px] leading-[19px]"
          aria-label="导入明细表"
        >
          <colgroup>
            <col className="w-[5%]" />
            <col className="w-[9%]" />
            <col className="w-[11%]" />
            <col className="w-[11%]" />
            <col className="w-[15%]" />
            <col className="w-[10%]" />
            <col className="w-[17%]" />
            <col className="w-[22%]" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={cn(TH_CLASS, "pl-5")}>行号</th>
              <th scope="col" className={TH_CLASS}>主贷人名字</th>
              <th scope="col" className={cn(TH_CLASS, "text-right")}>商贷金额<br />（元）</th>
              <th scope="col" className={cn(TH_CLASS, "text-right")}>结算金额<br />（元）</th>
              <th scope="col" className={TH_CLASS}>银行支行</th>
              <th scope="col" className={TH_CLASS}>回款日期</th>
              <th scope="col" className={TH_CLASS}>系统匹配订单</th>
              <th scope="col" className={cn(TH_CLASS, "pr-5")}>{detail.caliber_label}口径核对</th>
            </tr>
          </thead>
          <tbody>
            {detail.rows.map((row) => {
              const posted = row.status === "posted";
              const voided = row.status === "voided";
              const matched = row.matched_order;
              const formatError =
                row.status === "exception" &&
                row.exception_code != null &&
                FORMAT_ERROR_CODES.has(row.exception_code);
              return (
                <tr
                  key={row.id}
                  className={cn(
                    "[&:hover>td]:bg-surface-hover",
                    posted && "[&>td]:bg-surface-raised [&:hover>td]:bg-surface-raised",
                    voided && "opacity-60",
                  )}
                >
                  <td className={cn(TD_CLASS, "pl-5")}>
                    <span className="font-mono text-[12px] font-semibold tabular-nums text-foreground">
                      #{row.row_no}
                    </span>
                  </td>
                  <td className={TD_CLASS}>
                    <b className="block text-[14px] leading-5 font-semibold break-words text-foreground">
                      {displayClient(row)}
                    </b>
                  </td>
                  <td className={cn(TD_CLASS, "text-right")}>
                    <span className="font-mono text-[13px] whitespace-nowrap tabular-nums">
                      {displayLoanAmount(row)}
                    </span>
                  </td>
                  <td className={cn(TD_CLASS, "text-right")}>
                    <span className="font-mono text-[13px] font-semibold whitespace-nowrap tabular-nums">
                      {displaySettlementAmount(row)}
                    </span>
                  </td>
                  <td className={TD_CLASS}>
                    <span className="block leading-[19px] break-words">{displayBranch(row)}</span>
                  </td>
                  <td className={TD_CLASS}>
                    <span className="text-[13px] whitespace-nowrap tabular-nums">
                      {displayDate(row)}
                    </span>
                  </td>
                  <td className={TD_CLASS}>
                    {matched ? (
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[12px] leading-[18px] font-semibold break-all text-foreground">
                            {matched.finance_no}
                          </span>
                          {row.is_manual ? (
                            <FinancePill tone="amber" className="h-5 px-1.5">人工</FinancePill>
                          ) : null}
                        </div>
                        <span className="text-[12px] leading-[17px] break-words text-muted-foreground">
                          {matched.client_name ?? displayClient(row)} · {matched.institution_name}
                        </span>
                      </div>
                    ) : (
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-[12px] leading-[18px] font-semibold text-muted-foreground">
                          {row.exception_code === "order_unavailable"
                            ? "原匹配订单失效"
                            : "未匹配到唯一订单"}
                        </span>
                        <span className="text-[12px] leading-[17px] break-words text-muted-foreground">
                          {candidateHint(row)}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className={cn(TD_CLASS, "pr-5")}>
                    <div className="flex min-w-0 flex-col items-start gap-1">
                      {row.status === "ready" ? (
                        <span className="inline-flex items-center gap-1 text-[12px] leading-[18px] font-semibold text-pill-green-ink">
                          <span aria-hidden="true" className="size-[5px] shrink-0 rounded-full bg-current" />
                          可确认
                        </span>
                      ) : row.status === "exception" ? (
                        <FinancePill tone="red">
                          <span aria-hidden="true" className="size-[5px] rounded-full bg-current" />
                          {row.exception_label ?? "异常"}
                        </FinancePill>
                      ) : row.status === "posted" ? (
                        <FinancePill tone="green">已入账</FinancePill>
                      ) : (
                        <FinancePill tone="grey">已作废</FinancePill>
                      )}
                      {row.status === "ready" ? (
                        <span className="text-[12px] leading-[17px] text-muted-foreground">
                          本批{detail.caliber_label}未结 1 项 · 合计{" "}
                          {matched?.item_outstanding ? formatAmount(matched.item_outstanding) : "—"} 积分
                        </span>
                      ) : row.status === "exception" ? (
                        <span className="block max-w-full text-[12px] leading-[17px] break-words text-muted-foreground">
                          {row.exception_message ?? "—"}
                        </span>
                      ) : row.status === "posted" ? (
                        <span className="text-[12px] leading-[17px] text-muted-foreground">
                          {row.receipt_no ?? "—"} · 本批{detail.caliber_label} 1 项
                        </span>
                      ) : (
                        <span className="text-[12px] leading-[17px] text-muted-foreground">
                          本批已关闭，未入账
                        </span>
                      )}
                      {row.can_manual_match ? (
                        <ActionButton
                          variant="secondary"
                          size="sm"
                          className="mt-0.5"
                          onClick={() => onMatch(row)}
                        >
                          人工匹配
                        </ActionButton>
                      ) : formatError ? (
                        <span className="text-[12px] leading-[18px] text-muted-foreground">
                          修正模板后重新上传
                        </span>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-2.5 text-[12px] leading-[18px] text-muted-foreground">
        <span>共 {detail.total_count} 行 · 数据较多时表内滚动、表头固定</span>
        <span>模板原值单位为元（1 元 = 1 积分）；本批{detail.caliber_label}口径未结项整项结清</span>
      </div>
    </section>
  );
}

export function ImportCheckoutBar({
  detail,
  editable,
  onConfirm,
  onCloseBatch,
}: {
  detail: FinanceImportBatchDetail;
  editable: boolean;
  onConfirm: () => void;
  onCloseBatch: () => void;
}) {
  const remaining = detail.total_count - detail.posted_count;
  const showClose = editable && (detail.posted_count > 0 ? remaining > 0 : detail.total_count > 0);
  const confirmDisabled = !editable || detail.confirm_count === 0;
  return (
    <section
      className={cn(FINANCE_CARD_CLASS, "flex flex-wrap items-center justify-between gap-4 px-5 py-[18px]")}
      aria-labelledby="import-confirm-title"
    >
      <div className="min-w-0 flex-1 basis-[320px]">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="import-confirm-title" className="m-0 text-[16px] leading-6 font-bold text-foreground">
            本次确认入账
          </h2>
          {!editable && detail.read_only ? <FinancePill tone="grey">历史批次 · 只读查看</FinancePill> : null}
        </div>
        <div className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
          本批 <b className="font-semibold text-foreground">{detail.caliber_label}口径</b>可入账{" "}
          <b className="text-[18px] leading-6 font-bold text-foreground">{detail.confirm_count}</b> 行 ·{" "}
          <b className="text-[18px] leading-6 font-bold text-foreground">{formatAmount(detail.confirm_total)} 积分</b>{" "}
          · 涉及 {detail.confirm_order_count} 张财务订单；异常或金额不符的行不进入本次确认。
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <FinancePill tone="grey">批次凭证：{detail.voucher_name ?? "未上传"}</FinancePill>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            一次提交的所有行全有或全无；入账后不可改动或撤销
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {showClose ? (
          <button
            type="button"
            onClick={onCloseBatch}
            className="inline-flex h-10 items-center rounded-[6px] px-3 text-[14px] leading-5 font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            {detail.posted_count > 0 ? "关闭剩余" : "取消本批"}
          </button>
        ) : null}
        <ActionButton size="lg" onClick={onConfirm} disabled={confirmDisabled}>
          <CheckCircle2 aria-hidden="true" />
          {!editable
            ? "历史批次只读"
            : detail.confirm_count > 0
              ? `确认入账 · ${detail.confirm_count} 行 · ${formatAmount(detail.confirm_total)} 积分`
              : "暂无可确认行"}
        </ActionButton>
      </div>
    </section>
  );
}

function HistoryRow({
  item,
  current,
  busy,
  onOpen,
}: {
  item: FinanceImportBatchSummary;
  current: boolean;
  busy: boolean;
  onOpen: () => void;
}) {
  return (
    <tr
      className={cn(
        "transition-colors hover:bg-surface-hover",
        current && "bg-primary-soft hover:bg-primary-soft-strong",
      )}
    >
      <td className="border-b border-divider-soft px-3 py-3.5 text-[13px] first:pl-6 last:pr-6">
        <span className="font-mono text-[12px] whitespace-nowrap">{item.batch_no}</span>
      </td>
      <td className="border-b border-divider-soft px-3 py-3.5 text-[13px]">
        <b className="font-semibold break-all">{item.file_name}</b>
      </td>
      <td className="border-b border-divider-soft px-3 py-3.5 text-[13px]">
        <FinancePill tone="grey">{item.caliber_label}</FinancePill>
      </td>
      <td className="border-b border-divider-soft px-3 py-3.5 text-[13px]">
        <span className="flex flex-col gap-0.5">
          <span>{item.uploaded_by_name ?? "—"}</span>
          <span className="text-[12px] leading-[17px] text-muted-foreground">
            {formatDateTime(item.uploaded_at)}
          </span>
        </span>
      </td>
      <td className="border-b border-divider-soft px-3 py-3.5 text-[13px]">
        <FinancePill tone={BATCH_STATUS_TONE[item.status]}>{item.status_label}</FinancePill>
      </td>
      <td className="border-b border-divider-soft px-3 py-3.5 text-[13px] tabular-nums">
        {item.total_count} 行
      </td>
      <td className="border-b border-divider-soft px-3 py-3.5 text-right text-[13px] last:pr-6">
        <button
          type="button"
          onClick={onOpen}
          disabled={busy}
          className="rounded-[4px] text-[13px] leading-[18px] font-semibold text-primary-text underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy ? "加载中…" : "查看"}
        </button>
      </td>
    </tr>
  );
}

export function ImportHistoryCard({
  list,
  currentId,
  loadingBatchId,
  onOpenBatch,
}: {
  list: FinanceImportListResponse;
  currentId: number | null;
  loadingBatchId: number | null;
  onOpenBatch: (batchId: number) => void;
}) {
  return (
    <section className={FINANCE_CARD_CLASS} aria-labelledby="import-history-title">
      <div className="px-6 pt-5">
        <h2 id="import-history-title" className="m-0 text-[18px] leading-7 font-bold text-foreground">
          最近导入批次
        </h2>
        <p className="mt-1 mb-0 text-[13px] leading-[18px] text-muted-foreground">
          保留上传文件、导入前确认的口径、匹配结果、入账明细和关闭原因；历史批次只读查看。
        </p>
      </div>
      {list.items.length === 0 ? (
        <div className="px-6 py-8 text-center text-[13px] leading-[18px] text-muted-foreground">
          暂无导入批次。上传银行对账单后，真实批次会显示在这里。
        </div>
      ) : (
        <div className="mt-3.5 max-w-full overflow-x-auto">
          <table className="w-full min-w-[860px] table-fixed border-separate border-spacing-0 text-left text-[13px]" aria-label="最近导入批次">
            <colgroup>
              <col className="w-[15%]" />
              <col className="w-[28%]" />
              <col className="w-[8%]" />
              <col className="w-[16%]" />
              <col className="w-[10%]" />
              <col className="w-[8%]" />
              <col className="w-[15%]" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="border-b border-border px-3 py-3 text-[12px] font-semibold text-muted-foreground first:pl-6">批次</th>
                <th scope="col" className="border-b border-border px-3 py-3 text-[12px] font-semibold text-muted-foreground">文件</th>
                <th scope="col" className="border-b border-border px-3 py-3 text-[12px] font-semibold text-muted-foreground">口径</th>
                <th scope="col" className="border-b border-border px-3 py-3 text-[12px] font-semibold text-muted-foreground">上传</th>
                <th scope="col" className="border-b border-border px-3 py-3 text-[12px] font-semibold text-muted-foreground">状态</th>
                <th scope="col" className="border-b border-border px-3 py-3 text-[12px] font-semibold text-muted-foreground">明细</th>
                <th scope="col" className="border-b border-border px-3 py-3 text-right text-[12px] font-semibold text-muted-foreground last:pr-6">操作</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((item) => (
                <HistoryRow
                  key={item.id}
                  item={item}
                  current={item.id === currentId}
                  busy={loadingBatchId === item.id}
                  onOpen={() => onOpenBatch(item.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ImportFooterNote() {
  return (
    <FinanceFooterNote>
      匹配规则：银行支行解析为签单机构，再与主贷人名字一起匹配；商贷金额只作辅助校验。先按全部财务订单判重，再用放款、本批口径未结项、结算金额和日期校验，任何歧义都不自动入账。口径在上传前按整批确认（对公 / 对私 / 对公补贴 / 阶段政策 / 特别政策五选一），上传后不可切换、不逐行选择；每行只按本批口径的未结项整项结清，不拆项。模板金额单位为人民币元（1 元 = 1 积分）。数据来自真实财务订单与导入批次。
    </FinanceFooterNote>
  );
}

export function ImportStatusBanners({ detail }: { detail: FinanceImportBatchDetail }) {
  const hasPosts = detail.posted_count > 0;
  const unposted = detail.total_count - detail.posted_count;
  return (
    <>
      {hasPosts ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-[12px] border border-pill-green-ink/20 bg-pill-green px-4 py-3 text-[14px] leading-5 text-pill-green-ink"
        >
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-[8px] border border-current/20 bg-card"
          >
            <CheckCircle2 className="size-4" />
          </span>
          <div className="min-w-0 flex-1 basis-[400px]">
            <b className="font-bold">本批已确认入账</b> · {detail.posted_count} 行 ·{" "}
            {formatAmount(detail.posted_total)} 积分，已生成 {detail.posted_count} 笔回款。对应订单已收、银行结算和到期提醒随之更新。
          </div>
        </div>
      ) : null}
      {detail.closed_at ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2.5 rounded-[12px] border border-border bg-surface-raised px-4 py-3 text-[13px] leading-5"
        >
          <FinancePill tone="grey">
            {detail.status === "cancelled" ? "本批已取消" : "本批已关闭"}
          </FinancePill>
          <span>
            {hasPosts
              ? `本批还有 ${unposted} 行未入账，均已作废；已入账 ${detail.posted_count} 行仍保留在订单与银行结算中。`
              : "本批未入账，所有明细已作废，可重新上传文件形成新批次。"}
          </span>
        </div>
      ) : null}
    </>
  );
}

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
          className="grid size-11 place-items-center rounded-[10px] bg-primary-soft text-primary-text"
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

export function ImportParsingState({ detail }: { detail: FinanceImportBatchDetail }) {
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
          正在按“{detail.caliber_label}”口径解析并匹配：{detail.file_name}
        </b>
        <div className="mt-0.5 text-[12px] leading-[18px] text-muted-foreground">
          系统完整保留模板五列原值，并按“签单机构 + 主贷人姓名”匹配内部订单；未匹配、多候选、金额不符或格式错误的行逐行报异常。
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
          className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-pill-red text-pill-red-ink"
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
