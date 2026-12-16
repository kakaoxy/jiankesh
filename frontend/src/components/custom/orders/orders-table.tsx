"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2, RefreshCw, SearchX } from "lucide-react";

import { Pill } from "@/components/custom/orders/order-ui";
import { DisbursementConfirmDialog } from "@/components/custom/orders/disbursement-confirm-dialog";
import { cn } from "@/lib/utils";
import { canPerform, phaseHint, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { ORDER_PAGE_SIZE } from "@/lib/orders/list-query";
import { formatWan, primaryLoanAmount, resolveSplitAmounts } from "@/lib/orders/presentation";
import { canAccessBusinessConfirm } from "@/lib/orders/sales-allocation";
import type { Order } from "@/lib/orders/types";
import type { LoadStatus } from "@/lib/orders/use-order-list";

export const PAGE_SIZE = ORDER_PAGE_SIZE;

const ROW_ACTION_CLASS =
  "inline-flex h-8 items-center justify-center whitespace-nowrap rounded-[6px] px-3 text-[12px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus";

function listNumber(order: Order): string {
  return order.orderNo ?? "预约单";
}

function detailHref(order: Order): string {
  return `/orders/${order.orderNo ?? order.key}`;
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
  if (order.stage === "done") return `完结 ${order.completedAt?.slice(0, 5) ?? "—"}`;
  return "已归档";
}

function hintTone(order: Order): string {
  if (order.approvalResult === "rejected" || order.businessConfirm === "rejected") return "text-destructive";
  if (
    (order.stage === "approval" || order.stage === "disbursed") &&
    order.businessConfirm === "pending"
  ) {
    return "text-pill-amber-ink";
  }
  if (order.approvalResult === "pending") return "text-pill-amber-ink";
  return "text-muted-foreground";
}

function actionFor(
  order: Order,
  canUpdate: boolean,
  canDispatch: boolean,
  canConfirm: boolean,
  currentUserId: number | undefined,
): { href: string; label: string; strong: boolean } {
  if (order.stage === "dispatch") {
    return canDispatch
      ? { href: `/dispatch/${order.appointmentNo ?? order.key}`, label: "派单", strong: true }
      : { href: detailHref(order), label: "详情", strong: false };
  }
  if (order.stage === "sign") {
    return canUpdate
      ? { href: `/orders/${order.orderNo ?? order.key}/sign-confirm`, label: "签单确认", strong: true }
      : { href: detailHref(order), label: "详情", strong: false };
  }
  if (canUpdate && canPerform(order, "register_approval")) {
    return { href: `/orders/${order.orderNo ?? order.key}/approval`, label: "登记审批", strong: true };
  }
  // 030：无 order.appointment.update 时不能给「去确认」入口（进入后无法操作）。
  if (
    canAccessBusinessConfirm(order, { canConfirm, canUpdate, currentUserId }) &&
    order.approvalResult === "approved" &&
    canPerform(order, "business_confirm")
  ) {
    return { href: detailHref(order), label: "去确认", strong: false };
  }
  return { href: detailHref(order), label: "详情", strong: false };
}

/** 030：列表只显示商贷金额；审批/放款阶段取审批商贷，其余取申请商贷。 */
function amountMain(order: Order): number | undefined {
  const approvedStage =
    order.stage === "approval" || order.stage === "disbursed" || order.stage === "done";
  if (approvedStage) {
    const total = order.approvedAmount ?? order.amount;
    return primaryLoanAmount(
      order.loanMethod,
      resolveSplitAmounts(
        order.loanMethod,
        total,
        order.approvalCommercialAmount,
        order.approvalFundAmount,
      ),
      total,
    );
  }
  return primaryLoanAmount(
    order.loanMethod,
    resolveSplitAmounts(order.loanMethod, order.amount, order.commercialAmount, order.fundAmount),
    order.amount,
  );
}

function amountHint(order: Order): string {
  const missing = amountMain(order) === undefined;
  const stage =
    order.stage === "approval"
      ? "审批商贷"
      : order.stage === "disbursed" || order.stage === "done"
        ? "放款商贷"
        : "申请商贷";
  return missing ? `${stage} · 未拆分` : stage;
}

function pageWindow(current: number, total: number): number[] {
  const size = Math.min(5, total);
  let start = Math.max(1, current - 2);
  start = Math.min(start, total - size + 1);
  return Array.from({ length: size }, (_, index) => start + index);
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 6 }, (_, index) => (
        <tr key={index} className="h-[58px] border-b border-divider-users last:border-b-0">
          <td colSpan={11} className="px-3">
            <div className="h-8 w-full animate-pulse rounded-[4px] bg-surface-hover" />
          </td>
        </tr>
      ))}
    </>
  );
}

export function OrdersTable({
  orders,
  total,
  page,
  status,
  error,
  refreshing,
  onPageChange,
  onResetFilters,
  onRetry,
  onRefresh,
  canUpdate,
  canDispatch = false,
  canConfirm = false,
  currentUserId,
}: {
  orders: Order[];
  /** 是否具备 order.case.update：放款登记等写操作必须叠加权限门，避免按钮点了必 403。 */
  canUpdate: boolean;
  /** 是否具备 order.dispatch.update：派单入口按权限收敛。 */
  canDispatch?: boolean;
  /** 是否具备 order.appointment.update：业务确认入口按权限收敛。 */
  canConfirm?: boolean;
  /** 046：业务确认只归当前报单人，第二销售人只读。 */
  currentUserId?: number;
  total: number;
  page: number;
  status: LoadStatus;
  error: string | null;
  refreshing: boolean;
  onPageChange: (page: number) => void;
  onResetFilters: () => void;
  onRetry: () => void;
  onRefresh: () => void;
}) {
  const [disburseTarget, setDisburseTarget] = useState<Order | null>(null);
  const totalPages = Math.max(1, Math.ceil(total / ORDER_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const loading = status === "loading";

  return (
    <>
      <div className="overflow-x-auto" tabIndex={0} aria-label="订单名册表格，可横向滚动">
        <table className="w-full min-w-[1080px] table-fixed border-collapse">
          <colgroup>
            <col className="w-[13%]" />
            <col className="w-[8%]" />
            <col className="w-[12%]" />
            <col className="w-[10%]" />
            <col className="w-[7%]" />
            <col className="w-[9%]" />
            <col className="w-[11%]" />
            <col className="w-[7%]" />
            <col className="w-[6%]" />
            <col className="w-[7%]" />
            <col className="w-[10%]" />
          </colgroup>
          <thead>
            <tr className="h-12 bg-primary/5 text-left text-[12px] font-semibold tracking-[0.08em] text-primary-text uppercase">
              <th className="px-3 font-semibold">订单 / 签单门店</th>
              <th className="px-3 font-semibold">客户</th>
              <th className="px-3 font-semibold">物业地址</th>
              <th className="px-3 font-semibold">状态</th>
              <th className="px-3 font-semibold">报单人</th>
              <th className="px-3 font-semibold">预约签单</th>
              <th className="px-3 font-semibold">签单机构</th>
              <th className="px-3 text-right font-semibold">商贷（万）</th>
              <th className="px-3 font-semibold">跟单人</th>
              <th className="px-3 font-semibold">更新</th>
              <th className="px-3 text-right font-semibold">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? <SkeletonRows /> : null}
            {!loading && status === "error" ? (
              <tr>
                <td colSpan={11}>
                  <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
                    <p className="text-[13px] font-semibold text-foreground">订单加载失败</p>
                    <p className="text-[12px] text-muted-foreground">{error ?? "请稍后重试。"}</p>
                    <button
                      type="button"
                      onClick={onRetry}
                      className="mt-1 inline-flex h-[28px] items-center gap-1 rounded-[6px] border border-border-strong px-3 text-[12px] font-semibold text-foreground hover:border-primary-border hover:text-primary-text"
                    >
                      <RefreshCw aria-hidden="true" className="size-3" />
                      重试
                    </button>
                  </div>
                </td>
              </tr>
            ) : null}
            {!loading && status === "ready"
              ? orders.map((order) => {
                  const action = actionFor(
                    order,
                    canUpdate,
                    canDispatch,
                    canConfirm,
                    currentUserId,
                  );
                  const isAppointment = order.key.startsWith("A-");
                  return (
                    <tr
                      key={order.key}
                      className="h-[58px] border-b border-divider-users transition-colors last:border-b-0 hover:bg-surface-hover"
                    >
                      <td className="px-3 py-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <Link
                            href={detailHref(order)}
                            className={cn(
                              "block truncate text-[13px] font-semibold text-foreground hover:text-primary-text focus-visible:outline-2 focus-visible:outline-primary-focus",
                              isAppointment && "text-muted-foreground",
                            )}
                          >
                            {listNumber(order)}
                          </Link>
                          {order.stage === "dispatch" ? (
                            <span className="shrink-0 rounded-[4px] border border-dashed border-border-strong px-1 text-[12px] text-text-faint">
                              未分配
                            </span>
                          ) : order.stage === "sign" ? (
                            <span className="shrink-0 rounded-[4px] bg-primary-soft px-1 text-[12px] text-primary-text">
                              已分配
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-[12px] text-muted-foreground">{order.store}</p>
                      </td>
                      <td className="px-3 py-2">
                        <p className="truncate text-[13px] font-medium text-foreground">{order.clientName}</p>
                        <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                          {order.loanCount ?? "—"} · {order.loanMethod?.replace("贷", "") ?? "—"}
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        {order.propertyAddress ? (
                          <p
                            className="truncate text-[12px] text-foreground"
                            title={order.propertyAddress}
                          >
                            {order.propertyAddress}
                          </p>
                        ) : (
                          <p className="text-[12px] text-muted-foreground">—</p>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
                        <p className={cn("mt-1 truncate text-[12px]", hintTone(order))}>{phaseHint(order)}</p>
                      </td>
                      <td className="px-3 py-2">
                        <p className="truncate text-[12px] text-foreground">{order.sales?.trim() || "—"}</p>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {order.appointmentDate ? (
                          <p className="text-[12px] font-medium text-foreground">
                            {order.appointmentDate.slice(5)}
                            {order.appointmentTime ? ` ${order.appointmentTime}` : ""}
                          </p>
                        ) : (
                          <p className="text-[12px] text-muted-foreground">未预约</p>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <p className="truncate text-[12px] font-semibold text-foreground">{bankMain(order)}</p>
                        <p className="mt-0.5 truncate text-[12px] text-muted-foreground">{bankSub(order)}</p>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <p className="text-[13px] font-semibold text-foreground">
                          {amountMain(order) === undefined
                            ? "—"
                            : `${formatWan(amountMain(order))} 万`}
                        </p>
                        <p className="mt-0.5 text-[12px] text-muted-foreground">{amountHint(order)}</p>
                      </td>
                      <td className="px-3 py-2">
                        <p className="truncate text-[12px] text-foreground">{order.owner || "—"}</p>
                      </td>
                      <td className="px-3 py-2 text-[12px] whitespace-nowrap text-muted-foreground">{order.updatedAt}</td>
                      <td className="px-3 py-2 text-right">
                        {canUpdate && canPerform(order, "disburse") && !order.disbursement ? (
                          <button
                            type="button"
                            onClick={() => setDisburseTarget(order)}
                            className={cn(ROW_ACTION_CLASS, "bg-primary text-white hover:bg-primary-strong")}
                          >
                            确认放款
                          </button>
                        ) : (
                          <Link
                            href={action.href}
                            className={cn(
                              ROW_ACTION_CLASS,
                              action.strong
                                ? "bg-primary text-white hover:bg-primary-strong"
                                : "border border-border-strong text-foreground hover:border-primary-border hover:bg-primary-soft hover:text-primary-text",
                            )}
                          >
                            {action.label}
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })
              : null}
          </tbody>
        </table>
        {!loading && status === "ready" && orders.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
            <SearchX aria-hidden="true" className="size-6 text-text-faint" />
            <p className="text-[13px] font-semibold text-foreground">没有符合条件的订单</p>
            <p className="text-[12px] text-muted-foreground">调整 tab、银行、跟单人或搜索关键词后再试。</p>
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-1 text-[12px] font-semibold text-primary-text underline underline-offset-2"
            >
              清除筛选
            </button>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider-users px-4 py-3">
        <p className="flex items-center gap-1 text-[12px] text-muted-foreground">
          {refreshing ? <Loader2 aria-hidden="true" className="size-3 animate-spin" /> : null}
          共 {total} 笔 · 第 {currentPage}/{totalPages} 页
        </p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
            className="h-[26px] rounded-[6px] border border-border px-2 text-[12px] text-muted-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:enabled:text-foreground"
          >
            上一页
          </button>
          {pageWindow(currentPage, totalPages).map((item) => (
            <button
              key={item}
              type="button"
              aria-current={item === currentPage ? "page" : undefined}
              onClick={() => onPageChange(item)}
              className={cn(
                "size-[26px] rounded-[6px] text-[12px]",
                item === currentPage
                  ? "bg-primary-soft font-semibold text-primary-text"
                  : "border border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {item}
            </button>
          ))}
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
            className="h-[26px] rounded-[6px] border border-border px-2 text-[12px] text-muted-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:enabled:text-foreground"
          >
            下一页
          </button>
        </div>
      </div>
      <DisbursementConfirmDialog
        key={disburseTarget?.key ?? "none"}
        order={disburseTarget}
        open={Boolean(disburseTarget)}
        onOpenChange={(open) => {
          if (!open) setDisburseTarget(null);
        }}
        onDone={() => {
          setDisburseTarget(null);
          onRefresh();
        }}
      />
    </>
  );
}
