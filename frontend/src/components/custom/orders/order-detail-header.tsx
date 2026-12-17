"use client";

import Link from "next/link";
import { ArrowUpRight, Copy } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OrderScreenHeader, Pill } from "@/components/custom/orders/order-ui";
import { bankBranchLabel, formatWan } from "@/lib/orders/presentation";
import { phaseHint, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import type { BusinessConfirmStatus, Order } from "@/lib/orders/types";

export function OrderDetailHeader({
  order,
  orderNo,
  refreshing,
  confirmStatus,
  approvalSummary,
  appliedCommercial,
  appliedHint,
  financeNo,
  canDispatchOrder,
  canSign,
  canCancel,
  canUpdate,
  canRequestReassign,
  canRegisterApproval,
  canDisburse,
  approvalActionLabel,
  onCopyOrderNo,
  onOpenCancel,
  onOpenReassign,
}: {
  order: Order;
  orderNo: string;
  refreshing: boolean;
  confirmStatus: BusinessConfirmStatus;
  approvalSummary: string;
  appliedCommercial: number | undefined;
  appliedHint: string;
  financeNo: string;
  canDispatchOrder: boolean;
  canSign: boolean;
  canCancel: boolean;
  canUpdate: boolean;
  canRequestReassign: boolean;
  canRegisterApproval: boolean;
  canDisburse: boolean;
  approvalActionLabel: string;
  onCopyOrderNo: () => void | Promise<void>;
  onOpenCancel: () => void;
  onOpenReassign: () => void | Promise<void>;
}) {
  return (
    <>
      <OrderScreenHeader
        eyebrow="ORDER DETAIL · 订单详情"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[24px]">{orderNo}</span>
            <button
              type="button"
              onClick={() => void onCopyOrderNo()}
              aria-label="复制订单编号"
              className="flex size-7 items-center justify-center rounded-[6px] border border-border bg-card text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <Copy aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        }
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            {confirmStatus === "confirmed" ? <Pill tone="green">业务确认已确认</Pill> : null}
            {refreshing ? <Pill tone="grey">同步中…</Pill> : null}
          </>
        }
        description={
          <>
            {phaseHint(order)} · {order.clientName}
            {order.propertyAddress ? <> · 物业 {order.propertyAddress}</> : null} ·{" "}
            {order.bankFull || bankBranchLabel(order.bankShort, order.branch)} · 申请商贷{" "}
            <strong className="font-semibold text-foreground">
              {formatWan(appliedCommercial)} 万
            </strong>
            {appliedHint ? <> · {appliedHint}</> : null} · {approvalSummary}
          </>
        }
        meta={
          <>
            <span>跟单 {order.owner || "未分配"}</span>
            <span aria-hidden="true">·</span>
            <span>签单 {order.signDate || "未登记"}</span>
            <span aria-hidden="true">·</span>
            <span>放款条件 {order.approval?.condition ?? "—"}</span>
            <span aria-hidden="true">·</span>
            <span>财务单 {financeNo}</span>
          </>
        }
        actions={
          <>
            {canDispatchOrder ? (
              <Link
                href={`/dispatch/${order.appointmentNo ?? order.key}`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                派单
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            ) : null}
            {canSign ? (
              <Link
                href={`/orders/${order.key}/sign-confirm`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                签单确认
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            ) : null}
            {canCancel && canUpdate ? (
              <ActionButton variant="secondary" size="sm" onClick={onOpenCancel}>
                取消订单
              </ActionButton>
            ) : null}
            {canRequestReassign ? (
              <ActionButton variant="secondary" size="sm" onClick={() => void onOpenReassign()}>
                申请改派
              </ActionButton>
            ) : null}
            {canRegisterApproval && canUpdate ? (
              <Link
                href={`/orders/${order.key}/approval`}
                className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                {approvalActionLabel}
              </Link>
            ) : null}
            {canDisburse && canUpdate ? (
              <Link
                href={`/orders/${order.key}/disbursement`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                登记放款
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            ) : null}
          </>
        }
        back={{ href: "/orders", label: "返回名册" }}
      />

      {order.stage === "cancelled" ? (
        <div className="mb-4 rounded-[8px] border border-border bg-secondary px-[14px] py-3">
          <p className="text-[13px] font-semibold text-foreground">订单已取消</p>
          <p className="mt-1 text-[12px] leading-[1.6] text-muted-foreground">
            取消原因：{order.cancelReason || "未填写"} · 取消时间：{order.cancelledAt || "未记录"}
          </p>
        </div>
      ) : null}
    </>
  );
}
