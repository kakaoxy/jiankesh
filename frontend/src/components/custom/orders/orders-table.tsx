"use client";

import Link from "next/link";
import { SearchX } from "lucide-react";

import { Pill } from "@/components/custom/orders/order-ui";
import { cn } from "@/lib/utils";
import { CONFIRM_LABELS, STAGE_HINTS, STAGE_LABELS, STAGE_TONES, formatWan } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";

export const PAGE_SIZE = 8;

function listNumber(order: Order): string {
  return order.orderNo ?? "预约单";
}

function bankMain(order: Order): string {
  if (order.stage === "dispatch" || order.stage === "cancelled") return "—";
  return `${order.bankShort ?? ""}${order.branch ?? ""}`;
}

function bankSub(order: Order): string {
  if (order.stage === "dispatch") return `意向 · ${order.bankShort ?? "待定"}`;
  if (order.stage === "cancelled") return "未签单";
  if (order.stage === "sign") return "待签单确认";
  if (order.stage === "approval") return `签单 ${order.signDate?.slice(5) ?? "—"}`;
  if (order.stage === "disbursed") return `放款 ${order.disbursement?.date.slice(5) ?? "—"}`;
  return "已归档";
}

function orderHint(order: Order): string {
  if (order.stage === "approval" && order.businessConfirm) {
    return `业务确认 · ${CONFIRM_LABELS[order.businessConfirm]}`;
  }
  if (order.stage === "disbursed") return `放款 ${order.disbursement?.date.slice(5) ?? ""}`;
  if (order.stage === "cancelled") return order.cancelReason ?? "已取消";
  return STAGE_HINTS[order.stage];
}

function actionFor(order: Order): { href: string; label: string; strong: boolean } {
  if (order.stage === "dispatch") {
    return { href: `/dispatch/${order.appointmentNo ?? order.key}`, label: "派单", strong: true };
  }
  if (order.stage === "sign") {
    return { href: `/orders/${order.orderNo ?? order.key}/sign-confirm`, label: "签单确认", strong: true };
  }
  return {
    href: `/orders/${order.orderNo ?? order.key}`,
    label: order.stage === "approval" ? "查看" : "详情",
    strong: false,
  };
}

export function OrdersTable({
  visible,
  filteredCount,
  page,
  totalPages,
  onPageChange,
  onResetFilters,
}: {
  visible: Order[];
  filteredCount: number;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onResetFilters: () => void;
}) {
  return (
    <>
        <div className="overflow-x-auto" tabIndex={0} aria-label="订单名册表格，可横向滚动">
          <table className="w-full min-w-[1080px] table-fixed border-collapse">
            <colgroup>
              <col className="w-[19%]" />
              <col className="w-[10%]" />
              <col className="w-[16%]" />
              <col className="w-[18%]" />
              <col className="w-[11%]" />
              <col className="w-[7%]" />
              <col className="w-[7%]" />
              <col className="w-[12%]" />
            </colgroup>
            <thead>
              <tr className="h-12 bg-primary/5 text-left text-[9px] font-semibold tracking-[0.08em] text-primary-text uppercase">
                <th className="px-3 font-semibold">订单 / 门店</th>
                <th className="px-3 font-semibold">客户</th>
                <th className="px-3 font-semibold">状态</th>
                <th className="px-3 font-semibold">签单机构</th>
                <th className="px-3 text-right font-semibold">金额（万）</th>
                <th className="px-3 font-semibold">跟单人</th>
                <th className="px-3 font-semibold">更新</th>
                <th className="px-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((order) => {
                const action = actionFor(order);
                const isAppointment = order.key.startsWith("A-");
                return (
                  <tr key={order.key} className="h-[58px] border-b border-divider-users transition-colors last:border-b-0 hover:bg-[#fffaf8]">
                    <td className="px-3 py-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Link
                          href={`/orders/${order.orderNo ?? order.key}`}
                          className={cn(
                            "block truncate text-[11px] font-semibold text-foreground hover:text-primary-text focus-visible:outline-2 focus-visible:outline-primary-focus",
                            isAppointment && "text-muted-foreground",
                          )}
                        >
                          {listNumber(order)}
                        </Link>
                        {order.stage === "dispatch" ? (
                          <span className="shrink-0 rounded-[3px] border border-dashed border-border-strong px-1 text-[8.5px] text-text-faint">
                            未分配
                          </span>
                        ) : order.stage === "sign" ? (
                          <span className="shrink-0 rounded-[3px] bg-primary-soft px-1 text-[8.5px] text-primary-text">已分配</span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-[9.5px] text-muted-foreground">{order.store}</p>
                    </td>
                    <td className="px-3 py-2">
                      <p className="truncate text-[11px] font-medium text-foreground">{order.clientName}</p>
                      <p className="mt-0.5 truncate text-[9.5px] text-muted-foreground">
                        {order.loanCount ?? "—"} · {order.loanMethod?.replace("贷", "") ?? "—"}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <Pill tone={STAGE_TONES[order.stage]}>{STAGE_LABELS[order.stage]}</Pill>
                      <p
                        className={cn(
                          "mt-1 truncate text-[9px]",
                          order.stage === "approval" && order.businessConfirm === "rejected"
                            ? "text-destructive"
                            : order.stage === "approval" && order.businessConfirm === "pending"
                              ? "text-[#8a5300]"
                              : "text-muted-foreground",
                        )}
                      >
                        {orderHint(order)}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <p className="truncate text-[10.5px] font-semibold text-foreground">{bankMain(order)}</p>
                      <p className="mt-0.5 truncate text-[9px] text-muted-foreground">{bankSub(order)}</p>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <p className="text-[11.5px] font-semibold text-foreground">{formatWan(order.amount)} 万</p>
                      <p className="mt-0.5 text-[9px] text-muted-foreground">
                        {order.stage === "approval"
                          ? `审批 ${formatWan(order.approvedAmount)} 万`
                          : order.stage === "disbursed" || order.stage === "done"
                            ? `放款 ${formatWan(order.approvedAmount)} 万`
                            : "申请金额"}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <p className="truncate text-[10.5px] text-foreground">{order.owner || "—"}</p>
                    </td>
                    <td className="px-3 py-2 text-[9.5px] whitespace-nowrap text-muted-foreground">{order.updatedAt}</td>
                    <td className="px-3 py-2 text-right">
                      <Link
                        href={action.href}
                        className={cn(
                          "inline-flex h-[26px] items-center justify-center rounded-[6px] px-2.5 text-[10px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                          action.strong
                            ? "bg-primary text-white hover:bg-primary-strong"
                            : "border border-border-strong text-foreground hover:border-primary-border hover:bg-primary-soft hover:text-primary-text",
                        )}
                      >
                        {action.label}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
              <SearchX aria-hidden="true" className="size-6 text-text-faint" />
              <p className="text-[12px] font-semibold text-foreground">没有符合条件的订单</p>
              <p className="text-[10px] text-muted-foreground">调整 tab、银行、跟单人或搜索关键词后再试。</p>
              <button
                type="button"
                onClick={onResetFilters}
                className="mt-1 text-[10px] font-semibold text-primary-text underline underline-offset-2"
              >
                清除筛选
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider-users px-4 py-3">
          <p className="text-[10px] text-muted-foreground">
            共 {filteredCount} 笔 · 显示 {visible.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–
            {(page - 1) * PAGE_SIZE + visible.length} 笔
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="h-[26px] rounded-[6px] border border-border px-2 text-[10px] text-muted-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:enabled:text-foreground"
            >
              上一页
            </button>
            {Array.from({ length: totalPages }, (_, index) => index + 1).map((item) => (
              <button
                key={item}
                type="button"
                aria-current={item === page ? "page" : undefined}
                onClick={() => onPageChange(item)}
                className={cn(
                  "size-[26px] rounded-[6px] text-[10px]",
                  item === page
                    ? "bg-primary-soft font-semibold text-primary-text"
                    : "border border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {item}
              </button>
            ))}
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              className="h-[26px] rounded-[6px] border border-border px-2 text-[10px] text-muted-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:enabled:text-foreground"
            >
              下一页
            </button>
          </div>
        </div>
    </>
  );
}
