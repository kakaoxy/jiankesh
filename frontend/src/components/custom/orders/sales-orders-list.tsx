"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CalendarDays, CircleAlert, FileCheck2, Loader2, RefreshCw } from "lucide-react";

import { SearchInput } from "@/components/custom/form-controls";
import { cn } from "@/lib/utils";
import { phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { parseOrderListState, type OrderListState } from "@/lib/orders/list-query";
import {
  CONFIRM_LABELS,
  CONFIRM_TONES,
  formatWan,
  orderRouteKey,
  primaryLoanAmount,
  resolveSplitAmounts,
} from "@/lib/orders/presentation";
import { useOrderList, useOrderStats } from "@/lib/orders/use-order-list";
import { useOrderListUrlState } from "@/lib/orders/use-order-list-url";
import { canAccessBusinessConfirm } from "@/lib/orders/sales-allocation";
import type { Order } from "@/lib/orders/types";

const TONE_CLASS: Record<string, string> = {
  amber: "bg-pill-amber text-pill-amber-ink",
  blue: "bg-pill-blue text-pill-blue-ink",
  violet: "bg-pill-plum text-pill-plum-ink",
  teal: "bg-pill-green text-pill-green-ink",
  green: "bg-pill-green text-pill-green-ink",
  grey: "bg-surface-hover text-muted-foreground",
  red: "bg-primary-soft text-primary-text",
  primary: "bg-primary-soft text-primary-text",
};

const TABS = [
  { key: "all", label: "全部" },
  { key: "confirm", label: "待我确认" },
  { key: "disbursed", label: "已放款" },
  { key: "done", label: "已完成" },
  { key: "dispatch", label: "待派单" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/** 030：我的订单金额只显示商贷；有审批金额时取审批商贷，否则取申请商贷。 */
function commercialAmountOf(order: Order): number | undefined {
  const total = order.approvedAmount ?? order.amount;
  return primaryLoanAmount(
    order.loanMethod,
    order.approvedAmount !== undefined
      ? resolveSplitAmounts(
          order.loanMethod,
          total,
          order.approvalCommercialAmount,
          order.approvalFundAmount,
        )
      : resolveSplitAmounts(order.loanMethod, total, order.commercialAmount, order.fundAmount),
    total,
  );
}

function tabOf(state: OrderListState): TabKey {
  if (state.needsConfirm) return "confirm";
  if (state.tab === "disbursed" || state.tab === "done" || state.tab === "dispatch") return state.tab;
  return "all";
}

export function SalesOrdersList({
  canConfirm = true,
  canUpdate = false,
  userId,
}: {
  canConfirm?: boolean;
  /** 具备 order.case.update 的运营/管理员可代报单人确认；第二销售人默认无此权限。 */
  canUpdate?: boolean;
  userId: number;
}) {
  const searchParams = useSearchParams();
  const paramsString = searchParams.toString();
  const state = useMemo(
    () => parseOrderListState(new URLSearchParams(paramsString)),
    [paramsString],
  );
  const list = useOrderList(state, "sales");
  const statsState = useOrderStats(state, "sales");
  const tab = tabOf(state);
  const { keywordDraft, setKeywordDraft, update } = useOrderListUrlState(state);

  function selectTab(next: TabKey) {
    if (next === "confirm") {
      update({ tab: "all", needsConfirm: true, page: 1 });
    } else {
      update({ tab: next === "all" ? "all" : next, needsConfirm: false, page: 1 });
    }
  }

  const totalPages = Math.max(1, Math.ceil(list.total / 8));
  const pendingCount = statsState.stats?.pending_confirm ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold tracking-[0.18em] text-primary-text uppercase">MY ORDERS · 我的订单</p>
          <div className="mt-2 flex items-center gap-2.5">
            <h1 className="text-[24px] leading-none font-semibold tracking-[-0.02em] text-foreground">我的订单</h1>
            <span className="inline-flex h-[21px] items-center rounded-full bg-secondary px-2 text-[12px] font-medium text-muted-foreground">
              {statsState.stats?.total ?? list.total} 笔
            </span>
          </div>
          <p className="mt-2 text-[13px] text-muted-foreground">查看报单进度、业务确认与放款结果；待确认订单请及时处理，避免影响归档与结算。</p>
        </div>
        <Link
          href="/sales/new"
          className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
        >
          <FileCheck2 aria-hidden="true" className="size-3.5" />
          新建报单
        </Link>
      </div>

      {pendingCount > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-primary-border bg-primary-soft px-3.5 py-2.5 text-[12px] text-primary-text">
          <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="font-semibold">{pendingCount} 笔业务确认等待您复核</span>
          <span className="text-muted-foreground">未确认会阻塞归档、结算与绩效，但不阻塞放款。</span>
          <button type="button" onClick={() => selectTab("confirm")} className="ml-auto font-semibold underline-offset-2 hover:underline">
            查看待确认 →
          </button>
        </div>
      ) : null}

      <section className="overflow-hidden rounded-[12px] border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="订单筛选">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => selectTab(item.key)}
                className={cn(
                  "relative h-8 rounded-[6px] px-2.5 text-[12px] focus-visible:outline-2 focus-visible:outline-primary-focus",
                  tab === item.key ? "font-semibold text-primary-text" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
                {item.key === "confirm" && pendingCount > 0 ? (
                  <span className="ml-1 text-[12px] text-primary">{pendingCount}</span>
                ) : null}
                {tab === item.key ? <span className="absolute inset-x-2 -bottom-[9px] h-0.5 rounded-full bg-primary" /> : null}
              </button>
            ))}
          </div>
          <SearchInput
            label="搜索我的订单"
            value={keywordDraft}
            onChange={(event) => setKeywordDraft(event.target.value)}
            onClear={() => {
              setKeywordDraft("");
              update({ keyword: "", page: 1 });
            }}
            placeholder="搜索编号、客户、经纪人"
            maxLength={64}
            className="w-full sm:w-[240px]"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] table-fixed text-left" aria-label="我的订单">
            <thead className="h-10 bg-primary/5 text-[12px] text-primary-text">
              <tr>
                <th className="w-[190px] px-4 font-semibold">订单 / 预约单</th>
                <th className="w-[110px] px-2 font-semibold">客户</th>
                <th className="w-[130px] px-2 font-semibold">状态</th>
                <th className="w-[140px] px-2 font-semibold">签单银行</th>
                <th className="w-[100px] px-2 text-right font-semibold">商贷（万）</th>
                <th className="w-[100px] px-2 font-semibold">业务确认</th>
                <th className="w-[92px] px-3 font-semibold">操作</th>
              </tr>
            </thead>
            <tbody>
              {list.status === "loading"
                ? Array.from({ length: 5 }, (_, index) => (
                    <tr key={index} className="h-[54px] border-b border-divider-users last:border-b-0">
                      <td colSpan={7} className="px-4">
                        <div className="h-7 animate-pulse rounded bg-surface-hover" />
                      </td>
                    </tr>
                  ))
                : null}
              {list.status === "ready"
                ? list.orders.map((order) => (
                    <tr key={order.key} className="h-[54px] border-b border-divider-users text-[12px] last:border-b-0 hover:bg-surface-hover">
                      <td className="px-4">
                        <div className="flex flex-col gap-0.5">
                          <Link
                            href={`/orders/${orderRouteKey(order)}`}
                            aria-label={`查看订单详情 ${order.orderNo ?? order.appointmentNo ?? order.key}`}
                            className={cn(
                              "truncate font-mono font-medium hover:text-primary-text focus-visible:outline-2 focus-visible:outline-primary-focus",
                              order.orderNo ? "text-foreground" : "text-muted-foreground",
                            )}
                          >
                            {order.orderNo ?? "预约单"}
                          </Link>
                          <span className="truncate text-[12px] text-muted-foreground">
                            {order.appointmentNo} · {order.store}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 font-medium text-foreground">{order.clientName}</td>
                      <td className="px-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={cn("inline-flex h-[19px] items-center gap-1 rounded-full px-1.5 text-[12px] font-medium", TONE_CLASS[phaseTone(order)])}>
                            <span className="size-1 rounded-full bg-current" />
                            {phaseLabel(order)}
                          </span>
                          {order.salesId !== userId ? (
                            <span className="inline-flex h-[19px] items-center rounded-full bg-pill-blue px-1.5 text-[12px] font-semibold text-pill-blue-ink">
                              协作销售
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 text-muted-foreground">
                        {order.bankShort ? `${order.bankShort}${order.branch ?? ""}` : "未分配"}
                      </td>
                      <td className="px-2 text-right">
                        <span className="font-semibold text-foreground">{formatWan(commercialAmountOf(order))}</span>
                        <span className="ml-1 text-[12px] text-muted-foreground">
                          {commercialAmountOf(order) === undefined
                            ? "未拆分"
                            : order.approvedAmount !== undefined
                              ? "审批"
                              : "申请"}
                        </span>
                      </td>
                      <td className="px-2">
                        {order.businessConfirm ? (
                          <span className={cn("inline-flex h-[19px] items-center gap-1 rounded-full px-1.5 text-[12px] font-medium", TONE_CLASS[CONFIRM_TONES[order.businessConfirm]])}>
                            <span className="size-1 rounded-full bg-current" />
                            {CONFIRM_LABELS[order.businessConfirm]}
                          </span>
                        ) : (
                          <span className="text-[12px] text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3">
                        {canAccessBusinessConfirm(order, {
                          canConfirm,
                          canUpdate,
                          currentUserId: userId,
                        }) &&
                        order.orderNo &&
                        order.approvalResult === "approved" &&
                        order.businessConfirm !== "confirmed" ? (
                          <Link
                            href={`/sales/orders/${orderRouteKey(order)}`}
                            className="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-border-strong bg-card px-2 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                          >
                            复核
                            <ArrowRight aria-hidden="true" className="size-2.5" />
                          </Link>
                        ) : (
                          <Link
                            href={`/orders/${orderRouteKey(order)}`}
                            className="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-border-strong bg-card px-2 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                          >
                            查看
                            <ArrowRight aria-hidden="true" className="size-2.5" />
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))
                : null}
              {list.status === "error" ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <p className="text-[13px] font-medium text-foreground">订单加载失败</p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">{list.error ?? "请稍后重试。"}</p>
                    <button
                      type="button"
                      onClick={() => void list.refresh()}
                      className="mt-2 inline-flex h-7 items-center gap-1 rounded-[6px] border border-border-strong px-2.5 text-[12px] font-semibold text-foreground"
                    >
                      <RefreshCw aria-hidden="true" className="size-3" />
                      重试
                    </button>
                  </td>
                </tr>
              ) : null}
              {list.status === "ready" && list.orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <CalendarDays aria-hidden="true" className="mx-auto size-5 text-text-faint" />
                    <p className="mt-2 text-[13px] font-medium text-foreground">没有符合条件的订单</p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">调整筛选条件或搜索关键词后再试。</p>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[12px] text-muted-foreground">
          <span className="flex items-center gap-1">
            {list.refreshing ? <Loader2 aria-hidden="true" className="size-3 animate-spin" /> : null}
            共 {list.total} 笔
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={state.page <= 1}
              onClick={() => update({ page: state.page - 1 })}
              className="h-[26px] rounded-[6px] border border-border px-2 text-[12px] disabled:cursor-not-allowed disabled:opacity-40"
            >
              上一页
            </button>
            <span className="px-1">
              {state.page}/{totalPages}
            </span>
            <button
              type="button"
              disabled={state.page >= totalPages}
              onClick={() => update({ page: state.page + 1 })}
              className="h-[26px] rounded-[6px] border border-border px-2 text-[12px] disabled:cursor-not-allowed disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      </section>

      <div className="rounded-[8px] border bg-pill-amber px-3 py-2.5 text-[12px] leading-[1.55] text-pill-amber-ink">
        订单来自订单服务；确认/驳回会实时更新并通知跟单人。
      </div>
    </div>
  );
}
