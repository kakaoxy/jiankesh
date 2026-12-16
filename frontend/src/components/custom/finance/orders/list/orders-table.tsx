"use client";

import { useCallback } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";

import {
  FinancePill,
  FINANCE_TEXT_LINK_CLASS,
} from "@/components/custom/finance/finance-ui";
import {
  buildDueLine,
  costBadgeText,
  dueToneClass,
  FINANCE_STATUS_META,
} from "@/components/custom/finance/order-shared";
import type { FinanceOrderListItem } from "@/lib/api/finance";
import { formatAmount, formatShortDate } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

export function OrdersTable({
  items,
  selectedIds,
  selectableIds,
  selectableIdsReady,
  allSelected,
  someSelected,
  busy = false,
  onToggleRow,
  onToggleAll,
}: {
  items: FinanceOrderListItem[];
  selectedIds: Set<number>;
  selectableIds: number[];
  /** 全量可处理 ID 是否已就绪；未就绪时表头为中性加载态，不误报「没有可处理订单」。 */
  selectableIdsReady: boolean;
  allSelected: boolean;
  someSelected: boolean;
  busy?: boolean;
  onToggleRow: (item: FinanceOrderListItem) => void;
  onToggleAll: () => void;
}) {
  const selectAllPending = !selectableIdsReady;
  const headerRef = useCallback(
    (el: HTMLInputElement | null) => {
      if (el) el.indeterminate = selectableIdsReady && someSelected && !allSelected;
    },
    [allSelected, selectableIdsReady, someSelected],
  );
  const selectableCount = selectableIds.length;
  const headerTitle = selectAllPending
    ? "正在加载可处理订单…"
    : selectableCount === 0
      ? "当前筛选结果没有可处理的订单"
      : "全选当前筛选结果中可处理的订单";

  return (
    <div
      className={cn("overflow-x-auto transition-opacity", busy && "opacity-60")}
      aria-busy={busy || selectAllPending ? "true" : undefined}
    >
      {selectAllPending && !busy ? (
        <div className="h-[2px] w-full overflow-hidden bg-primary-soft" aria-hidden="true">
          <div className="h-full w-1/3 animate-pulse bg-primary/60" />
        </div>
      ) : null}
      <table className="w-full min-w-[1000px] table-fixed border-collapse text-left">
        <caption className="sr-only">财务订单账簿</caption>
        <colgroup>
          <col className="w-[42px]" />
          <col className="w-[24%]" />
          <col className="w-[17.5%]" />
          <col className="w-[14.5%]" />
          <col className="w-[14.5%]" />
          <col className="w-[15%]" />
          <col className="w-[8%]" />
        </colgroup>
        <thead>
          <tr className="bg-surface-raised">
            <th scope="col" className="h-11 border-b border-border pr-0.5 pl-6">
              <input
                ref={headerRef}
                type="checkbox"
                aria-label={selectAllPending ? "正在加载可处理订单…" : "全选当前筛选结果中可处理的订单"}
                checked={allSelected}
                disabled={selectAllPending || selectableCount === 0 || busy}
                title={headerTitle}
                onChange={onToggleAll}
                className="size-4 cursor-pointer rounded-[4px] align-middle accent-primary disabled:cursor-not-allowed disabled:opacity-40"
              />
            </th>
            <th
              scope="col"
              className="h-11 border-b border-border px-3 text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground"
            >
              财务订单 / 客户
            </th>
            <th
              scope="col"
              className="h-11 border-b border-border px-3 text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground"
            >
              签单机构 / 签单日
            </th>
            <th
              scope="col"
              className="h-11 border-b border-border px-3 text-right text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground"
            >
              对银行应收
            </th>
            <th
              scope="col"
              className="h-11 border-b border-border px-3 text-right text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground"
            >
              对员工应付
            </th>
            <th
              scope="col"
              className="h-11 border-b border-border px-3 text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground"
            >
              到期提醒
            </th>
            <th
              scope="col"
              className="h-11 border-b border-border pr-6 pl-3 text-right text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground"
            >
              操作
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const selected = selectedIds.has(item.id);
            const statusMeta = FINANCE_STATUS_META[item.status];
            const dueLines = [
              buildDueLine(
                "应收",
                item.receivable_state,
                item.receivable_due_date,
                item.receivable_note,
              ),
              buildDueLine(
                "应付",
                item.payable_state,
                item.payable_due_date,
                item.payable_note,
              ),
            ];
            const costText = costBadgeText(item);
            return (
              <tr
                key={item.id}
                className={cn(
                  "border-b border-divider-soft last:border-b-0",
                  selected ? "bg-primary-soft" : "hover:bg-surface-hover/60",
                )}
              >
                <td className="py-[13px] pr-0.5 pl-6 align-middle">
                  <input
                    type="checkbox"
                    aria-label={`选择财务订单 ${item.finance_no}${
                      item.selectable ? "" : `（${item.select_disabled_reason ?? "不可处理"}）`
                    }`}
                    checked={selected}
                    disabled={!item.selectable || busy}
                    title={item.select_disabled_reason ?? ""}
                    onChange={() => onToggleRow(item)}
                    className="size-4 cursor-pointer rounded-[4px] align-middle accent-primary disabled:cursor-not-allowed disabled:opacity-40"
                  />
                </td>
                <td className="px-3 py-[13px] align-middle">
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/finance/orders/${item.id}`}
                        className="font-mono text-[14px] leading-5 font-bold text-foreground underline-offset-4 hover:text-primary-text hover:underline focus-visible:rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                      >
                        {item.finance_no}
                      </Link>
                      <FinancePill tone={statusMeta.tone}>{statusMeta.label}</FinancePill>
                      {item.advance_subsidy ? (
                        <FinancePill tone="grey" className="h-5">
                          垫付补贴
                        </FinancePill>
                      ) : null}
                      {item.has_cost ? (
                        <FinancePill tone="amber" className="h-5">
                          {costText}
                        </FinancePill>
                      ) : null}
                    </div>
                    <div className="truncate text-[12px] leading-[18px] text-muted-foreground">
                      {item.client_name ?? "未填写客户"} · 按揭单 {item.order_no}
                    </div>
                  </div>
                </td>
                <td className="px-3 py-[13px] align-middle">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="truncate text-[14px] leading-5 font-medium text-foreground">
                      {item.institution_name}
                    </span>
                    <span className="truncate text-[12px] leading-[18px] text-muted-foreground">
                      签单 {formatShortDate(item.sign_date)} · 销售 {item.sales_name ?? "—"}
                    </span>
                  </div>
                </td>
                <td className="px-3 py-[13px] text-right align-middle">
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-[14px] leading-5 font-bold whitespace-nowrap text-foreground tabular-nums">
                      {item.disbursed ? "" : "预估 "}
                      {formatAmount(item.receivable_total)} 积分
                    </span>
                    <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
                      {item.disbursed
                        ? `已收 ${formatAmount(item.receivable_paid)} 积分`
                        : "签单预估 · 待放款后确定"}
                    </span>
                  </div>
                </td>
                <td className="px-3 py-[13px] text-right align-middle">
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-[14px] leading-5 font-bold whitespace-nowrap text-foreground tabular-nums">
                      {item.disbursed ? "" : "预估 "}
                      {formatAmount(item.payable_total)} 积分
                    </span>
                    <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
                      {item.disbursed
                        ? `已付 ${formatAmount(item.payable_paid)} 积分`
                        : "签单预估 · 放款后重算"}
                    </span>
                  </div>
                </td>
                <td className="px-3 py-[13px] align-middle">
                  <div className="flex flex-col gap-0.5">
                    {dueLines.map((line) => (
                      <div
                        key={line.kind}
                        className={cn(
                          "flex items-center gap-1.5 text-[12px] leading-[18px] whitespace-nowrap",
                          dueToneClass(line.tone),
                          line.tone === "over" && "font-semibold",
                          line.tone === "soon" && "font-medium",
                        )}
                      >
                        <span aria-hidden="true" className="size-[5px] shrink-0 rounded-full bg-current" />
                        <span className="font-semibold">{line.kind}</span>
                        <span>{line.text}</span>
                      </div>
                    ))}
                  </div>
                </td>
                <td className="py-[13px] pr-6 pl-3 text-right align-middle">
                  <Link href={`/finance/orders/${item.id}`} className={FINANCE_TEXT_LINK_CLASS}>
                    查看
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function buildPages(current: number, total: number): (number | "ellipsis-l" | "ellipsis-r")[] {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages: (number | "ellipsis-l" | "ellipsis-r")[] = [1];
  const start = Math.max(2, Math.min(current - 1, total - 4));
  const end = Math.min(total - 1, Math.max(current + 1, 5));
  if (start > 2) pages.push("ellipsis-l");
  for (let page = start; page <= end; page += 1) pages.push(page);
  if (end < total - 1) pages.push("ellipsis-r");
  pages.push(total);
  return pages;
}

export function OrdersPagination({
  page,
  pageSize,
  total,
  busy = false,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  busy?: boolean;
  onChange: (page: number) => void;
}) {
  if (total <= 0) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  const pages = buildPages(page, totalPages);
  const pageBtn =
    "inline-flex size-8 items-center justify-center rounded-[6px] text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
      <span className="text-[12px] leading-[18px] text-muted-foreground">
        当前显示 {start}–{end} 张财务订单 · 共 {total} 张 · 每页 {pageSize} 条
      </span>
      <nav className="flex items-center gap-1.5" aria-label="分页">
        <button
          type="button"
          aria-label="上一页"
          className={cn(pageBtn, "border border-border bg-card text-foreground hover:bg-surface-hover")}
          disabled={busy || page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>
        {pages.map((entry) =>
          typeof entry === "number" ? (
            <button
              key={entry}
              type="button"
              aria-label={`第 ${entry} 页`}
              aria-current={entry === page ? "page" : undefined}
              onClick={() => onChange(entry)}
              disabled={busy}
              className={cn(
                pageBtn,
                entry === page
                  ? "border border-primary-border bg-primary-soft font-semibold text-primary-text"
                  : "border border-border bg-card text-foreground hover:bg-surface-hover",
              )}
            >
              {entry}
            </button>
          ) : (
            <span key={entry} aria-hidden="true" className="px-0.5 text-[13px] text-muted-foreground">
              …
            </span>
          ),
        )}
        <button
          type="button"
          aria-label="下一页"
          className={cn(pageBtn, "border border-border bg-card text-foreground hover:bg-surface-hover")}
          disabled={busy || page >= totalPages}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </nav>
    </div>
  );
}
