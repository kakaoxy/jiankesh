"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, CalendarDays, CircleAlert, FileCheck2 } from "lucide-react";

import { SearchInput } from "@/components/custom/form-controls";
import { cn } from "@/lib/utils";
import { bankBranchLabel, CONFIRM_LABELS, CONFIRM_TONES, formatWan, orderRouteKey, STAGE_LABELS, STAGE_TONES } from "@/lib/orders/presentation";
import { useOrderStore } from "@/lib/orders/store";

const TABS = ["全部", "待我确认", "已放款", "待派单"] as const;
type Tab = (typeof TABS)[number];

const TONE_CLASS: Record<string, string> = {
  amber: "bg-[#fdf3df] text-[#8a5300]",
  blue: "bg-[#eaf2ff] text-[#1246a8]",
  violet: "bg-[#f3ecff] text-[#6b21a8]",
  teal: "bg-[#e6f7f5] text-[#0f6b5f]",
  green: "bg-[#e7f8ec] text-[#016630]",
  grey: "bg-[#f4f2f0] text-[#6f6860]",
  red: "bg-[#fff1f1] text-[#990000]",
  primary: "bg-primary-soft text-primary-text",
};

export function SalesOrdersList() {
  const { orders, hydrated } = useOrderStore("sales");
  const [tab, setTab] = useState<Tab>("全部");
  const [query, setQuery] = useState("");

  const pendingCount = orders.filter(
    (item) =>
      item.businessConfirm === "pending" &&
      (item.stage === "approval" || item.stage === "disbursed"),
  ).length;

  const rows = useMemo(() => {
    return orders
      .filter((order) => {
        if (tab === "待我确认") return order.businessConfirm === "pending" && (order.stage === "approval" || order.stage === "disbursed") && Boolean(order.orderNo);
        if (tab === "已放款") return order.stage === "disbursed" || order.stage === "done";
        if (tab === "待派单") return order.stage === "dispatch";
        return true;
      })
      .filter((order) => {
        const keyword = query.trim();
        if (!keyword) return true;
        return `${order.orderNo ?? ""}${order.appointmentNo ?? ""}${order.clientName}${order.store}${order.sales}${order.bankShort ?? ""}`.includes(keyword);
      });
  }, [orders, query, tab]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[9px] font-semibold tracking-[0.18em] text-primary-text uppercase">MY ORDERS · 我的订单</p>
          <div className="mt-2 flex items-center gap-2.5">
            <h1 className="text-[25px] leading-none font-semibold tracking-[-0.02em] text-foreground">我的订单</h1>
            <span className="inline-flex h-[21px] items-center rounded-full bg-secondary px-2 text-[9px] font-medium text-muted-foreground">{orders.length} 笔</span>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">查看报单进度、业务确认与放款结果；待确认订单请及时处理，避免影响归档与结算。</p>
        </div>
        <Link
          href="/sales/new"
          className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
        >
          <FileCheck2 aria-hidden="true" className="size-3.5" />
          新建报单
        </Link>
      </div>

      {pendingCount > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[9px] border border-primary-border bg-primary-soft px-3.5 py-2.5 text-[10px] text-primary-text">
          <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="font-semibold">{pendingCount} 笔业务确认等待您复核</span>
          <span className="text-muted-foreground">未确认会阻塞归档、结算与绩效，但不阻塞放款。</span>
          <button type="button" onClick={() => setTab("待我确认")} className="ml-auto font-semibold underline-offset-2 hover:underline">
            查看待确认 →
          </button>
        </div>
      ) : null}

      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="订单筛选">
            {TABS.map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={tab === item}
                onClick={() => setTab(item)}
                className={cn(
                  "relative h-8 rounded-[6px] px-2.5 text-[10.5px] focus-visible:outline-2 focus-visible:outline-primary-focus",
                  tab === item ? "font-semibold text-primary-text" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item}
                {item === "待我确认" && pendingCount > 0 ? <span className="ml-1 text-[8.5px] text-primary">{pendingCount}</span> : null}
                {tab === item ? <span className="absolute inset-x-2 -bottom-[9px] h-0.5 rounded-full bg-primary" /> : null}
              </button>
            ))}
          </div>
          <SearchInput label="搜索我的订单" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")} placeholder="搜索编号、客户、门店" className="w-full sm:w-[240px]" />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] table-fixed text-left" aria-label="我的订单">
            <thead className="h-10 bg-primary/5 text-[9px] text-primary-text">
              <tr>
                <th className="w-[190px] px-4 font-semibold">订单 / 预约单</th>
                <th className="w-[110px] px-2 font-semibold">客户</th>
                <th className="w-[130px] px-2 font-semibold">状态</th>
                <th className="w-[140px] px-2 font-semibold">签单银行</th>
                <th className="w-[100px] px-2 text-right font-semibold">金额（万）</th>
                <th className="w-[100px] px-2 font-semibold">业务确认</th>
                <th className="w-[92px] px-3 font-semibold">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((order) => (
                <tr key={order.key} className="h-[54px] border-b border-divider-users text-[10.5px] last:border-b-0 hover:bg-[#fffaf8]">
                  <td className="px-4">
                    <div className="flex flex-col gap-0.5">
                      <span className={cn("truncate font-mono font-medium", order.orderNo ? "text-foreground" : "text-muted-foreground")}>
                        {order.orderNo ?? "预约单"}
                      </span>
                      <span className="truncate text-[9px] text-muted-foreground">{order.appointmentNo} · {order.store}</span>
                    </div>
                  </td>
                  <td className="px-2 font-medium text-foreground">{order.clientName}</td>
                  <td className="px-2">
                    <span className={cn("inline-flex h-[19px] items-center gap-1 rounded-full px-1.5 text-[8.5px] font-medium", TONE_CLASS[STAGE_TONES[order.stage]])}>
                      <span className="size-1 rounded-full bg-current" />
                      {STAGE_LABELS[order.stage]}
                    </span>
                  </td>
                  <td className="px-2 text-muted-foreground">{order.bankShort ? bankBranchLabel(order.bankShort, order.branch) : "未分配"}</td>
                  <td className="px-2 text-right">
                    <span className="font-semibold text-foreground">{formatWan(order.approvedAmount ?? order.amount)}</span>
                    <span className="ml-1 text-[8.5px] text-muted-foreground">{order.approvedAmount ? "审批" : "申请"}</span>
                  </td>
                  <td className="px-2">
                    {order.businessConfirm ? (
                      <span className={cn("inline-flex h-[19px] items-center gap-1 rounded-full px-1.5 text-[8.5px] font-medium", TONE_CLASS[CONFIRM_TONES[order.businessConfirm]])}>
                        <span className="size-1 rounded-full bg-current" />
                        {CONFIRM_LABELS[order.businessConfirm]}
                      </span>
                    ) : (
                      <span className="text-[9px] text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3">
                    {order.orderNo && (order.stage === "approval" || order.stage === "disbursed" || order.stage === "done") ? (
                      <Link href={`/sales/orders/${orderRouteKey(order)}`} className="inline-flex h-7 items-center gap-0.5 rounded-[5px] border border-border-strong bg-card px-2 text-[9px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus">
                        {order.businessConfirm === "pending" ? "复核" : "查看"}
                        <ArrowRight aria-hidden="true" className="size-2.5" />
                      </Link>
                    ) : (
                      <span className="text-[9px] text-muted-foreground">{order.stage === "cancelled" ? "已取消" : "待更新"}</span>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <CalendarDays aria-hidden="true" className="mx-auto size-5 text-text-faint" />
                    <p className="mt-2 text-[11px] font-medium text-foreground">{hydrated ? "没有符合条件的订单" : "正在加载订单…"}</p>
                    <p className="mt-0.5 text-[9px] text-muted-foreground">调整筛选条件或搜索关键词后再试。</p>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[9px] text-muted-foreground">
          <span>共 {rows.length} 笔</span>
          <span>按最近更新排序</span>
        </div>
      </section>

      <div className="rounded-[9px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2.5 text-[9px] leading-[1.55] text-[#8a5300]">
        订单来自订单服务；确认/驳回会实时更新并通知跟单人。
      </div>
    </div>
  );
}
