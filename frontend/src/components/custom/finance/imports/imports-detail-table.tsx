"use client";

import { Download } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FINANCE_CARD_CLASS,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import type { FinanceImportBatchDetail, FinanceImportRow } from "@/lib/api/finance";
import { formatAmount } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import {
  candidateHint,
  displayBranch,
  displayClient,
  displayDate,
  displayLoanAmount,
  displaySettlementAmount,
} from "./imports-shared";
import { MobileField } from "./imports-mobile-field";

const FORMAT_ERROR_CODES = new Set([
  "client_invalid",
  "branch_invalid",
  "loan_amount_invalid",
  "settlement_amount_invalid",
  "date_invalid",
  "date_future",
]);

const TH_CLASS =
  "sticky top-0 z-[2] border-b border-border bg-surface-raised px-2 py-2.5 text-left align-middle text-[12px] leading-4 font-semibold tracking-[0.04em] text-muted-foreground";
const TD_CLASS = "border-b border-divider-soft px-2 py-2.5 align-middle";


function RowResult({
  row,
  detail,
  onMatch,
}: {
  row: FinanceImportRow;
  detail: FinanceImportBatchDetail;
  onMatch: (row: FinanceImportRow) => void;
}) {
  const matched = row.matched_order;
  const formatError =
    row.status === "exception" &&
    row.exception_code != null &&
    FORMAT_ERROR_CODES.has(row.exception_code);
  return (
    <>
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
        <span className="text-[12px] leading-[18px] text-muted-foreground">
          本批{detail.caliber_label}未结 1 项 · 合计{" "}
          {matched?.item_outstanding ? formatAmount(matched.item_outstanding) : "—"} 积分
        </span>
      ) : row.status === "exception" ? (
        <span className="block max-w-full text-[12px] leading-[18px] break-words text-muted-foreground">
          {row.exception_message ?? "—"}
        </span>
      ) : row.status === "posted" ? (
        <span className="text-[12px] leading-[18px] text-muted-foreground">
          {row.receipt_no ?? "—"} · 本批{detail.caliber_label} 1 项
        </span>
      ) : (
        <span className="text-[12px] leading-[18px] text-muted-foreground">本批已关闭，未入账</span>
      )}
      {row.can_manual_match ? (
        <ActionButton variant="secondary" size="sm" className="mt-0.5" onClick={() => onMatch(row)}>
          人工匹配
        </ActionButton>
      ) : formatError ? (
        <span className="text-[12px] leading-[18px] text-muted-foreground">
          修正模板后重新上传
        </span>
      ) : null}
    </>
  );
}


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
      <div className="hidden max-h-[620px] max-w-full overflow-auto border-t border-divider-soft min-[641px]:block">
        <table
          className="w-full min-w-[1080px] table-fixed border-separate border-spacing-0 text-left text-[13px] leading-[20px]"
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
                    <b className="block text-[14px] leading-5 font-semibold break-words whitespace-pre-wrap text-foreground">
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
                    <span className="block leading-[20px] break-words whitespace-pre-wrap">
                      {displayBranch(row)}
                    </span>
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
                        <span className="text-[12px] leading-[18px] break-words text-muted-foreground">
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
                        <span className="text-[12px] leading-[18px] break-words text-muted-foreground">
                          {candidateHint(row)}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className={cn(TD_CLASS, "pr-5")}>
                    <div className="flex min-w-0 flex-col items-start gap-1">
                      <RowResult row={row} detail={detail} onMatch={onMatch} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-3 border-t border-divider-soft p-4 min-[641px]:hidden">
        {detail.rows.map((row) => (
          <article
            key={row.id}
            className={cn(
              "rounded-[12px] border border-border bg-card p-4",
              row.status === "posted" && "bg-surface-raised",
              row.status === "voided" && "opacity-60",
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <b className="font-mono text-[14px] leading-5 font-semibold text-foreground">
                #{row.row_no}
              </b>
              <span className="text-[12px] text-muted-foreground">导入原值</span>
            </div>
            <dl className="mt-3 mb-0 flex flex-col gap-2.5">
              <MobileField label="主贷人名字">
                <b className="font-semibold whitespace-pre-wrap break-words">{displayClient(row)}</b>
              </MobileField>
              <MobileField label="商贷金额（元）" mono>{displayLoanAmount(row)}</MobileField>
              <MobileField label="结算金额（元）" mono>
                <b className="font-semibold">{displaySettlementAmount(row)}</b>
              </MobileField>
              <MobileField label="银行支行">
                <span className="whitespace-pre-wrap break-words">{displayBranch(row)}</span>
              </MobileField>
              <MobileField label="回款日期" mono>{displayDate(row)}</MobileField>
            </dl>
            <div className="mt-3 rounded-[8px] bg-surface-raised p-3">
              <div className="text-[12px] leading-[18px] text-muted-foreground">系统匹配订单</div>
              {row.matched_order ? (
                <div className="mt-1 flex min-w-0 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[12px] leading-[18px] font-semibold break-all text-foreground">
                      {row.matched_order.finance_no}
                    </span>
                    {row.is_manual ? (
                      <FinancePill tone="amber" className="h-5 px-1.5">人工</FinancePill>
                    ) : null}
                  </div>
                  <span className="text-[12px] leading-[18px] break-words text-muted-foreground">
                    {row.matched_order.client_name ?? displayClient(row)} ·{" "}
                    {row.matched_order.institution_name}
                  </span>
                </div>
              ) : (
                <div className="mt-1 flex min-w-0 flex-col gap-0.5">
                  <span className="text-[12px] leading-[18px] font-semibold text-muted-foreground">
                    {row.exception_code === "order_unavailable"
                      ? "原匹配订单失效"
                      : "未匹配到唯一订单"}
                  </span>
                  <span className="text-[12px] leading-[18px] break-words text-muted-foreground">
                    {candidateHint(row)}
                  </span>
                </div>
              )}
            </div>
            <div className="mt-3 flex flex-col items-start gap-1.5">
              <div className="text-[12px] leading-[18px] text-muted-foreground">
                {detail.caliber_label}口径核对
              </div>
              <RowResult row={row} detail={detail} onMatch={onMatch} />
            </div>
          </article>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-2.5 text-[12px] leading-[18px] text-muted-foreground">
        <span>共 {detail.total_count} 行 · 数据较多时表内滚动、表头固定</span>
        <span>模板原值单位为元（1 元 = 1 积分）；本批{detail.caliber_label}口径未结项整项结清</span>
      </div>
    </section>
  );
}
