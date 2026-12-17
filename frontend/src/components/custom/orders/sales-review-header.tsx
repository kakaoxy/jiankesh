"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Pill } from "@/components/custom/orders/order-ui";
import { cn } from "@/lib/utils";
import { CONFIRM_LABELS, bankName, formatMoney, formatWan } from "@/lib/orders/presentation";
import { phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import type { BusinessConfirmStatus, Order } from "@/lib/orders/types";

export function SalesReviewHeader({
  order,
  status,
  canConfirm,
  rejected,
  approvedCommercial,
  approvalHint,
  condition,
  cost,
  disbursementLabel,
  onOpenConfirm,
}: {
  order: Order;
  status: BusinessConfirmStatus;
  canConfirm: boolean;
  rejected: boolean;
  approvedCommercial: number;
  approvalHint: string;
  condition: string;
  cost: number;
  disbursementLabel: string;
  onOpenConfirm: () => void;
}) {
  return (
    <div>
      <Link
        href="/sales/orders"
        className="mb-3 inline-flex h-7 items-center gap-1 rounded-[6px] pr-2 text-[12px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
      >
        <ChevronLeft aria-hidden="true" className="size-3.5" />
        我的订单
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold tracking-[0.18em] text-primary-text uppercase">BUSINESS CONFIRM · 业务确认</p>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-[24px] leading-none font-semibold tracking-[-0.02em] text-foreground">{order.orderNo}</h1>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            <span
              className={cn(
                "inline-flex h-[21px] items-center gap-1 rounded-full px-2 text-[12px] font-medium",
                status === "pending" && "bg-primary-soft text-primary-text",
                status === "confirmed" && "bg-pill-green text-pill-green-ink",
                status === "rejected" && "bg-primary-soft text-primary-text",
              )}
            >
              <span className="size-1 rounded-full bg-current" />
              {status === "pending"
                ? canConfirm
                  ? "待您复核"
                  : "待报单人复核"
                : CONFIRM_LABELS[status]}
            </span>
          </div>
          <p className="mt-2 text-[13px] leading-[1.55] text-muted-foreground">
            {rejected ? (
              <>
                审批未通过 · 审批商贷{" "}
                <strong className="font-semibold text-foreground">0 万</strong> · 成本{" "}
                <strong className="font-semibold text-foreground">{formatMoney(cost)} 元</strong>
                。
                {status === "pending" && !canConfirm
                  ? "待报单人复核审批未通过信息、成本与对接经纪人；确认后订单保留，归档、结算与绩效保持锁定，等待跟单人重新登记审批。"
                  : "请复核审批未通过信息、成本与对接经纪人；确认后订单保留，归档、结算与绩效保持锁定，等待跟单人重新登记审批。"}
              </>
            ) : (
              <>
                审批商贷{" "}
                <strong className="font-semibold text-foreground">
                  {formatWan(approvedCommercial)} 万
                </strong>
                {approvalHint ? `（${approvalHint}）` : ""} · {condition} · 成本{" "}
                <strong className="font-semibold text-foreground">{formatMoney(cost)} 元</strong>
                。
                {status === "pending" && !canConfirm
                  ? "待报单人复核银行批复口径、成本与对接经纪人，确认后归档、结算与绩效解锁。"
                  : "请确认银行批复口径、成本与对接经纪人，确认后归档、结算与绩效解锁。"}
              </>
            )}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
            <span>{order.clientName}</span>
            <span aria-hidden="true">·</span>
            <span>{bankName(order.bankShort)}</span>
            <span aria-hidden="true">·</span>
            <span>签单 {order.signDate ?? "未登记"}</span>
            <span aria-hidden="true">·</span>
            <span>跟单 {order.owner || "未分配"}</span>
            <span aria-hidden="true">·</span>
            <span>{disbursementLabel}</span>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {status === "pending" && canConfirm ? (
            <ActionButton onClick={onOpenConfirm}>确认无误</ActionButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}
