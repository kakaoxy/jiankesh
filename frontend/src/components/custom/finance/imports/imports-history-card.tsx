"use client";

import { ActionButton } from "@/components/custom/action-button";
import { FINANCE_CARD_CLASS, FinancePill } from "@/components/custom/finance/finance-ui";
import type {
  FinanceImportBatchSummary,
  FinanceImportListResponse,
} from "@/lib/api/finance";
import { formatDateTime } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import { BATCH_STATUS_TONE } from "./imports-shared";
import { MobileField } from "./imports-mobile-field";


function HistoryRow({
  item,
  current,
  disabled,
  loading,
  onOpen,
}: {
  item: FinanceImportBatchSummary;
  current: boolean;
  disabled: boolean;
  loading: boolean;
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
          <span className="text-[12px] leading-[18px] text-muted-foreground">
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
          disabled={disabled}
          className="inline-flex min-h-11 items-center rounded-[4px] px-2 text-[13px] leading-[18px] font-semibold text-primary-text underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-45 min-[641px]:min-h-8 min-[641px]:px-1"
        >
          {loading ? "加载中…" : "查看"}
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
        <>
          <div className="mt-3.5 hidden max-w-full overflow-x-auto min-[641px]:block">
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
                  disabled={loadingBatchId !== null}
                  loading={loadingBatchId === item.id}
                  onOpen={() => onOpenBatch(item.id)}
                />
              ))}
            </tbody>
            </table>
          </div>
          <div className="mt-3.5 flex flex-col gap-3 px-4 pb-5 min-[641px]:hidden">
            {list.items.map((item) => (
              <article
                key={item.id}
                className={cn(
                  "rounded-[12px] border border-border bg-card p-4",
                  item.id === currentId && "border-primary-border bg-primary-soft",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <b className="font-mono text-[12px] leading-[18px] break-all text-foreground">
                    {item.batch_no}
                  </b>
                  <FinancePill tone={BATCH_STATUS_TONE[item.status]}>{item.status_label}</FinancePill>
                </div>
                <p className="mt-2 mb-0 text-[14px] leading-5 font-semibold break-all text-foreground">
                  {item.file_name}
                </p>
                <dl className="mt-3 mb-0 flex flex-col gap-2">
                  <MobileField label="口径">{item.caliber_label}</MobileField>
                  <MobileField label="上传">
                    {item.uploaded_by_name ?? "—"} · {formatDateTime(item.uploaded_at)}
                  </MobileField>
                  <MobileField label="明细">{item.total_count} 行</MobileField>
                </dl>
                <div className="mt-3 flex justify-end">
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() => onOpenBatch(item.id)}
                    disabled={loadingBatchId !== null}
                  >
                    {loadingBatchId === item.id ? "加载中…" : "查看"}
                  </ActionButton>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
