"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FINANCE_CARD_CLASS,
  FINANCE_TEXT_LINK_CLASS,
  FinancePill,
  FinanceSelect,
} from "@/components/custom/finance/finance-ui";
import type { FinanceReminderItem, FinanceReminderStats } from "@/lib/api/finance";
import { formatAmount, formatShortDate } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

export type QueueTab = "all" | "over" | "soon";
export type QueueType = "all" | FinanceReminderItem["kind"];

const TYPE_OPTIONS: { value: QueueType; label: string }[] = [
  { value: "all", label: "全部类型" },
  { value: "payable", label: "员工应付" },
  { value: "receivable", label: "银行应收" },
];

const TABS: { key: QueueTab; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "over", label: "已逾期" },
  { key: "soon", label: "7 天内到期" },
];

const TH_CLASS =
  "h-11 border-b border-border bg-surface-raised px-3 text-left align-middle text-[12px] leading-4 font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground";

const TD_CLASS = "border-b border-divider-soft px-3 py-[12px] align-middle";

/**
 * 待处理提醒卡片：类型下拉 + 到期状态页签可组合（均为客户端过滤）。
 * 列表顺序严格沿用后端 items（到期日升序、同日应付在前），不在前端重排。
 */
export function RemindersQueue({
  items,
  stats,
}: {
  items: FinanceReminderItem[];
  stats: FinanceReminderStats;
}) {
  const [filter, setFilter] = React.useState<QueueTab>("all");
  const [type, setType] = React.useState<QueueType>("all");
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  function handleTabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    setFilter(TABS[next].key);
    tabRefs.current[next]?.focus();
  }

  const counts: Record<QueueTab, number> = {
    all: stats.total_count,
    over: stats.overdue_count,
    soon: stats.soon_count,
  };

  const visible = React.useMemo(
    () =>
      items.filter(
        (item) =>
          (filter === "all" || item.state === filter) &&
          (type === "all" || item.kind === type),
      ),
    [items, filter, type],
  );

  const isFiltered = filter !== "all" || type !== "all";
  const isEmptyAll = stats.total_count === 0 && !isFiltered;
  const queueSub = isFiltered
    ? `筛选后 ${visible.length} 笔 · 按到期日从早到晚`
    : "按到期日从早到晚 · 仅展示已到期与 7 天内到期的未结项";

  const resetFilters = React.useCallback(() => {
    setFilter("all");
    setType("all");
  }, []);

  return (
    <section
      className={cn(FINANCE_CARD_CLASS, "overflow-hidden")}
      aria-labelledby="reminder-queue-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <h2
            id="reminder-queue-title"
            className="m-0 flex flex-wrap items-center gap-2 text-[18px] leading-7 font-bold text-foreground"
          >
            待处理提醒
            <FinancePill tone="grey">{stats.total_count} 笔待处理</FinancePill>
          </h2>
          <p className="mt-1 mb-0 text-[13px] leading-[18px] text-muted-foreground">
            {queueSub}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <FinanceSelect
            value={type}
            onChange={(value) => setType(value as QueueType)}
            options={TYPE_OPTIONS}
            ariaLabel="按提醒类型筛选"
            className="[&_select]:h-8 [&_select]:min-w-[132px]"
          />
        </div>
      </div>

      <div
        className="mt-3.5 flex items-center gap-1 overflow-x-auto border-b border-border px-6"
        role="tablist"
        aria-label="按到期状态筛选"
      >
        {TABS.map((tab, index) => {
          const selected = filter === tab.key;
          return (
            <button
              key={tab.key}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              id={`reminder-tab-${tab.key}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              aria-controls="reminder-queue-panel"
              onKeyDown={(event) => handleTabKey(event, index)}
              onClick={() => setFilter(tab.key)}
              className={cn(
                "inline-flex h-[46px] shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 text-[14px] leading-5 font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-focus",
                selected &&
                  "border-primary font-semibold text-primary-text hover:text-primary-text",
              )}
            >
              {tab.label}
              <span
                className={cn(
                  "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-surface px-1.5 text-[12px] leading-[18px] font-medium tabular-nums text-muted-foreground",
                  selected && "bg-primary-soft text-primary-text",
                )}
              >
                {counts[tab.key]}
              </span>
            </button>
          );
        })}
      </div>

      <div
        id="reminder-queue-panel"
        role="tabpanel"
        aria-labelledby={`reminder-tab-${filter}`}
      >
        {visible.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[660px] table-fixed border-collapse text-left text-[14px] leading-5">
                <thead>
                  <tr>
                    <th scope="col" className={cn(TH_CLASS, "w-[24%] pl-5")}>
                      提醒对象
                    </th>
                    <th scope="col" className={cn(TH_CLASS, "w-[24%]")}>
                      财务订单
                    </th>
                    <th scope="col" className={cn(TH_CLASS, "w-[14%]")}>
                      到期
                    </th>
                    <th scope="col" className={cn(TH_CLASS, "w-[16%] text-right")}>
                      未结积分
                    </th>
                    <th scope="col" className={cn(TH_CLASS, "w-[22%] pr-5 text-right")}>
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((item) => {
                    const isOverdue = item.state === "over";
                    return (
                      <tr
                        key={item.key}
                        className="last:[&>td]:border-b-0 hover:[&>td]:bg-surface-hover"
                      >
                        <td className={cn(TD_CLASS, "pl-5")}>
                          <div className="flex min-w-0 flex-col items-start gap-[3px]">
                            <FinancePill tone={item.kind === "payable" ? "orange" : "blue"}>
                              {item.kind_label}
                            </FinancePill>
                            <span className="mt-px block text-[14px] leading-5 font-semibold text-foreground">
                              {item.party_name}
                            </span>
                          </div>
                        </td>
                        <td className={TD_CLASS}>
                          <div className="flex min-w-0 flex-col gap-[3px]">
                            <Link
                              href={`/finance/orders/${item.finance_order_id}`}
                              className="inline-flex items-center gap-1.5 rounded-[4px] font-mono text-[13px] leading-[18px] font-semibold tracking-[-0.02em] text-foreground underline-offset-[3px] hover:text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                            >
                              {item.finance_no}
                            </Link>
                            <span className="block text-[12px] leading-[17px] break-words text-muted-foreground">
                              {item.order_no} · {item.client_name ?? "—"}
                            </span>
                          </div>
                        </td>
                        <td className={TD_CLASS}>
                          <div className="flex flex-col gap-[3px]">
                            <span
                              className={cn(
                                "flex items-center gap-[5px] text-[12px] leading-[18px] whitespace-nowrap",
                                isOverdue
                                  ? "font-semibold text-danger-deep"
                                  : "font-medium text-pill-orange-ink",
                              )}
                            >
                              <i
                                aria-hidden="true"
                                className="size-[5px] shrink-0 rounded-full bg-current"
                              />
                              {item.note}
                            </span>
                            <span className="text-[12px] leading-[18px] text-muted-foreground">
                              到期 {item.due_short || formatShortDate(item.due_date)}
                            </span>
                          </div>
                        </td>
                        <td className={cn(TD_CLASS, "text-right")}>
                          <span className="font-mono text-[14px] leading-5 font-semibold tracking-[-0.01em] whitespace-nowrap tabular-nums text-primary-text">
                            {formatAmount(item.outstanding)} 积分
                          </span>
                        </td>
                        <td className={cn(TD_CLASS, "pr-5 text-right")}>
                          <Link
                            href={item.action_href}
                            className={cn(FINANCE_TEXT_LINK_CLASS, "[&_svg]:size-3.5")}
                          >
                            {item.action_label}
                            <ArrowRight aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border px-6 py-2.5">
              <span className="text-[12px] leading-[18px] text-muted-foreground">
                共 {stats.total_count} 笔待处理提醒 · 按财务订单与到期项拆开列出
              </span>
              <span className="text-[12px] leading-[18px] text-muted-foreground">
                结清后自动关闭
              </span>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <span
              aria-hidden="true"
              className="mb-1 grid size-11 place-items-center rounded-[12px] bg-surface text-muted-foreground"
            >
              <Check className="size-5" />
            </span>
            <b className="text-[16px] leading-6 text-foreground">
              {isEmptyAll ? "暂无待处理提醒" : "当前筛选下没有待处理提醒"}
            </b>
            <span className="text-[13px] leading-[18px] text-muted-foreground">
              {isEmptyAll
                ? "当前没有已逾期或 7 天内到期的未结项；有未结项进入提醒范围时会显示在这里。"
                : "调整提醒类型或到期状态，查看其他提醒。"}
            </span>
            {isEmptyAll ? null : (
              <ActionButton
                variant="secondary"
                size="sm"
                className="mt-2"
                onClick={resetFilters}
              >
                清空筛选
              </ActionButton>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
