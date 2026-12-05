"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Info, Loader2, RotateCcw, SlidersHorizontal } from "lucide-react";

import { SearchInput, Select } from "@/components/custom/form-controls";
import { OrderScreenHeader } from "@/components/custom/orders/order-ui";
import { OrdersTable } from "@/components/custom/orders/orders-table";
import { cn } from "@/lib/utils";
import {
  DEFAULT_ORDER_LIST_STATE,
  ORDER_PAGE_SIZE,
  orderListStateToSearch,
  parseOrderListState,
  type OrderListState,
  type OrderTab,
} from "@/lib/orders/list-query";
import { useOrderList, useOrderStats } from "@/lib/orders/use-order-list";

type TabDef = { key: OrderTab; label: string };

const TABS: TabDef[] = [
  { key: "all", label: "全部" },
  { key: "dispatch", label: "待派单" },
  { key: "sign", label: "待签单确认" },
  { key: "approval", label: "审批 / 确认" },
  { key: "disbursed", label: "已放款" },
  { key: "done", label: "已完结" },
  { key: "cancelled", label: "已取消" },
];

export function OrdersBoard() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const paramsString = searchParams.toString();
  const state = useMemo(
    () => parseOrderListState(new URLSearchParams(paramsString)),
    [paramsString],
  );

  const list = useOrderList(state);
  const statsState = useOrderStats();
  const { stats } = statsState;
  const [keywordDraft, setKeywordDraft] = useState(state.keyword);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // URL 是查询状态唯一来源：外部导航（前进/后退/点 tab）时把输入框拉回 URL 值。
  // 这是“同步外部系统 -> 本地输入草稿”，不是渲染派生，故保留 effect。
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 同步 URL 查询值到输入框
    setKeywordDraft(state.keyword);
  }, [state.keyword]);

  const update = useCallback(
    (patch: Partial<OrderListState>) => {
      const query = orderListStateToSearch({ ...state, ...patch });
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, state],
  );

  // 关键词输入防抖：URL 是唯一查询状态源，刷新/返回都能还原。
  useEffect(() => {
    if (keywordDraft === state.keyword) return;
    const timer = window.setTimeout(() => {
      update({ keyword: keywordDraft.trim(), page: 1 });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [keywordDraft, state.keyword, update]);

  const totalPages = Math.max(1, Math.ceil(list.total / ORDER_PAGE_SIZE));
  useEffect(() => {
    if (list.status === "ready" && list.total > 0 && state.page > totalPages) {
      update({ page: totalPages });
    }
  }, [list.status, list.total, state.page, totalPages, update]);

  async function refreshAll() {
    setRefreshing(true);
    try {
      await Promise.all([list.refresh(), statsState.refresh()]);
    } finally {
      setRefreshing(false);
    }
  }

  function resetFilters() {
    update({ ...DEFAULT_ORDER_LIST_STATE, tab: state.tab });
  }

  function tabCount(tab: OrderTab): number | null {
    if (!stats) return null;
    switch (tab) {
      case "all":
        return stats.total;
      case "dispatch":
        return stats.dispatch;
      case "sign":
        return stats.sign;
      case "approval":
        return stats.approval;
      case "disbursed":
        return stats.disbursed;
      case "done":
        return stats.done;
      case "cancelled":
        return stats.cancelled;
    }
  }

  const pendingConfirm = stats?.pending_confirm ?? 0;
  const rejectedConfirm = stats?.rejected_confirm ?? 0;
  const signedCount = stats ? stats.approval + stats.disbursed + stats.done : 0;
  const signedAmount = stats
    ? (Number(stats.total_approved) / 10000).toLocaleString("zh-CN", { maximumFractionDigits: 1 })
    : "—";
  const busy = refreshing || list.refreshing || statsState.refreshing;

  return (
    <div className="flex flex-col gap-[18px]">
      <OrderScreenHeader
        eyebrow="MORTGAGE ORDERS · 订单作业"
        title="按揭订单"
        description="从报单预约到放款归档的唯一作业台。派单、签单与案件进度在同一处推进，所有变更实时同步销售端。"
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={busy}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-[6px] border border-border-strong px-3 text-[12px] font-medium text-foreground hover:border-primary-border hover:text-primary-text disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? (
                <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
              ) : (
                <RotateCcw aria-hidden="true" className="size-3.5" />
              )}
              刷新
            </button>
            <Link
              href="/sales/new"
              className="inline-flex h-[34px] items-center gap-1.5 rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              新建报单
            </Link>
          </div>
        }
      />

      {statsState.status === "error" ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[#efd9a9] bg-[#fdf3df] px-[14px] py-[10px] text-[10.5px] text-[#8a5300]">
          <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">统计加载失败：{statsState.error ?? "请稍后重试。"}</span>
          <button
            type="button"
            onClick={() => void statsState.refresh()}
            className="shrink-0 font-semibold underline underline-offset-2"
          >
            重试
          </button>
        </div>
      ) : null}

      {!noticeDismissed && pendingConfirm > 0 ? (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-[#f5d0d0] bg-primary-soft px-[14px] py-[10px] text-[10.5px] leading-[1.6] text-[#7f1d1d]">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <p className="min-w-0 flex-1">
            <strong className="font-semibold">{pendingConfirm} 笔订单等待报单人复核</strong>
            {rejectedConfirm > 0 ? `，其中 ${rejectedConfirm} 笔被驳回` : ""}。未确认会阻塞归档、结算与绩效，但不影响放款登记。
          </p>
          <button
            type="button"
            className="shrink-0 font-semibold underline decoration-[#d99a9a] underline-offset-2 hover:text-primary-text focus-visible:outline-2 focus-visible:outline-primary-focus"
            onClick={() => update({ tab: "all", needsConfirm: true, page: 1 })}
          >
            查看待确认 →
          </button>
          <button
            type="button"
            aria-label="关闭提示"
            className="shrink-0 text-[#a46a6a] hover:text-primary-text"
            onClick={() => setNoticeDismissed(true)}
          >
            ×
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatBlock
          label="待派单"
          value={stats ? stats.dispatch : "—"}
          unit="笔"
          hint={stats?.earliest_dispatch_at ? `最早预约 ${stats.earliest_dispatch_at}` : "暂无待派单"}
          onClick={() => update({ tab: "dispatch", needsConfirm: false, page: 1 })}
        />
        <StatBlock
          label="待签单确认"
          value={stats ? stats.sign : "—"}
          unit="笔"
          hint="已分配机构 · 待线下确认"
          onClick={() => update({ tab: "sign", needsConfirm: false, page: 1 })}
        />
        <StatBlock
          label="待业务确认"
          value={stats ? stats.pending_confirm : "—"}
          unit="笔"
          hint={`${rejectedConfirm} 笔驳回待修正 · 含已放款订单`}
          hot
          onClick={() => update({ tab: "all", needsConfirm: true, page: 1 })}
        />
        <StatBlock
          label="签单金额"
          value={signedAmount}
          unit="万"
          hint={`签单 ${signedCount} 笔 · 已放款 ${stats?.disbursed ?? 0} 笔`}
        />
      </div>

      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-start justify-between gap-2 px-4 pt-[14px]">
          <h2 className="text-[13px] font-semibold text-foreground">
            订单名册{" "}
            <span className="text-[10px] font-normal text-muted-foreground">
              {list.status === "loading" ? "加载中…" : `${list.total} 笔 · 按最近更新排序`}
            </span>
          </h2>
          {state.needsConfirm ? (
            <button
              type="button"
              onClick={() => update({ needsConfirm: false, page: 1 })}
              className="rounded-full border border-[#f5d0d0] bg-primary-soft px-2 py-0.5 text-[9px] font-semibold text-[#7f1d1d] hover:border-primary-border"
            >
              仅看待确认 / 驳回 · 清除筛选
            </button>
          ) : (
            <span className="text-[9.5px] text-muted-foreground">数据来自订单服务</span>
          )}
        </div>

        <div role="tablist" aria-label="订单状态筛选" className="mt-2 flex overflow-x-auto border-b border-border px-2">
          {TABS.map((item) => {
            const count = tabCount(item.key);
            const active = !state.needsConfirm && state.tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => update({ tab: item.key, needsConfirm: false, page: 1 })}
                className={cn(
                  "relative flex h-[38px] shrink-0 items-center gap-1.5 px-3 text-[11px] whitespace-nowrap",
                  active
                    ? "font-semibold text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
                <span className="rounded-full bg-[#f4f2f0] px-1.5 py-px text-[9px] text-muted-foreground">
                  {count ?? "—"}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-[10px]">
          <SearchInput
            label="搜索订单"
            value={keywordDraft}
            onChange={(event) => setKeywordDraft(event.target.value)}
            onClear={() => {
              setKeywordDraft("");
              update({ keyword: "", page: 1 });
            }}
            placeholder="搜索订单编号、客户、门店或机构"
            className="w-full sm:w-[240px]"
          />
          <Select
            aria-label="全部银行"
            value={state.bankBranchId ? String(state.bankBranchId) : "all"}
            onChange={(event) => {
              const value = event.target.value;
              update({ bankBranchId: value === "all" ? undefined : Number(value), page: 1 });
            }}
            className="w-[140px]"
          >
            <option value="all">全部银行</option>
            {(stats?.banks ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="全部跟单人"
            value={state.followUpId ? String(state.followUpId) : "all"}
            onChange={(event) => {
              const value = event.target.value;
              update({ followUpId: value === "all" ? undefined : Number(value), page: 1 });
            }}
            className="w-[140px]"
          >
            <option value="all">全部跟单人</option>
            {(stats?.owners ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
          <button
            type="button"
            aria-pressed={state.assignedOnly}
            onClick={() => update({ assignedOnly: !state.assignedOnly, page: 1 })}
            className={cn(
              "inline-flex h-[34px] items-center gap-1.5 rounded-[7px] border border-dashed px-2.5 text-[10px] whitespace-nowrap",
              state.assignedOnly
                ? "border-primary-border bg-primary-soft font-semibold text-primary-text"
                : "border-border-strong text-muted-foreground hover:border-border-hover hover:text-foreground",
            )}
          >
            <SlidersHorizontal aria-hidden="true" className="size-3" />
            只看已分配
          </button>
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[9.5px] text-muted-foreground">全部在办订单</span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-7 items-center gap-1 rounded-[6px] px-1.5 text-[10px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              重置
            </button>
          </div>
        </div>

        <OrdersTable
          orders={list.orders}
          total={list.total}
          page={state.page}
          status={list.status}
          error={list.error}
          refreshing={list.refreshing}
          onPageChange={(page) => update({ page })}
          onResetFilters={resetFilters}
          onRetry={() => void list.refresh()}
        />
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] text-text-faint">
        <p className="flex items-center gap-1.5">
          <Info aria-hidden="true" className="size-3" />
          数据来自订单服务，变更实时同步；刷新可获取最新状态。
        </p>
        <button type="button" onClick={() => void refreshAll()} disabled={busy} className="hover:text-foreground">
          刷新数据
        </button>
      </div>
    </div>
  );
}

function StatBlock({
  label,
  value,
  unit,
  hint,
  hot = false,
  onClick,
}: {
  label: string;
  value: number | string;
  unit?: string;
  hint: string;
  hot?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      <p className="text-[10.5px] font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-[23px] leading-none font-semibold tracking-[-0.02em] text-foreground">
        {typeof value === "number" ? value.toLocaleString("zh-CN") : value}
        {unit ? <span className="ml-1 text-[10px] font-normal text-muted-foreground">{unit}</span> : null}
      </p>
      <p className="mt-auto pt-3 text-[9px] text-muted-foreground">{hint}</p>
    </>
  );
  const classes = cn(
    "flex min-h-[120px] flex-col rounded-[10px] border bg-card px-4 py-3.5 text-left",
    hot ? "border-primary-border bg-[#fffafa]" : "border-border",
    onClick &&
      "transition-colors hover:border-primary-border hover:bg-[#fffaf8] focus-visible:outline-2 focus-visible:outline-primary-focus",
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={classes}>
        {content}
      </button>
    );
  }
  return <div className={classes}>{content}</div>;
}
