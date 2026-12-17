"use client";

import Link from "next/link";

import { SalesPolicySummary } from "@/components/custom/orders/sales-policy-summary";
import { Pill } from "@/components/custom/orders/order-ui";
import {
  bankName,
  formatMoney,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  secondaryLoanHint,
} from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

export function BusinessConfirmCard({
  order,
  approved,
  canBusinessConfirm,
}: {
  order: Order;
  approved: number;
  canBusinessConfirm: boolean;
}) {
  const status = order.businessConfirm;
  const rejected = status === "rejected";
  const confirmed = status === "confirmed";
  const approvalRejected = order.approvalResult === "rejected";
  const approvalSplit = resolveSplitAmounts(
    order.loanMethod,
    approved,
    order.approvalCommercialAmount,
    order.approvalFundAmount,
  );
  const appliedSplit = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  const approvedCommercial = primaryLoanAmount(order.loanMethod, approvalSplit, approved) ?? 0;
  const appliedCommercial = primaryLoanAmount(order.loanMethod, appliedSplit, order.amount) ?? 0;
  const diff = approvedCommercial - appliedCommercial;
  const approvedHint = secondaryLoanHint(approvalSplit, approved);

  return (
    <section
      className={cn(
        "rounded-[12px] border bg-card",
        confirmed ? "bg-pill-green" : "border-primary-border bg-danger-row",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-primary-border/60 px-[15px] py-3">
        <div>
          <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
            <span className={cn("flex size-4 items-center justify-center rounded-full text-[12px]", rejected ? "bg-primary-soft text-primary-text" : confirmed ? "bg-pill-green text-pill-green-ink" : "bg-primary-soft text-primary-text")}>
              {confirmed ? "✓" : "!"}
            </span>
            {confirmed
              ? approvalRejected
                ? "业务确认 · 已确认（审批未通过）"
                : "业务确认 · 已确认"
              : rejected
                ? "业务确认 · 已驳回"
                : "业务确认 · 待报单人复核"}
          </p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {confirmed
              ? approvalRejected
                ? "销售已确认审批未通过信息、成本金额与对接经纪人；归档、结算与绩效保持锁定。"
                : "销售已确认实际审批金额、放款条件、成本金额与对接经纪人。"
              : rejected
                ? "销售已驳回，等待跟单人修正后重新提交。"
                : `待 ${order.sales} 复核实际审批金额、放款条件、成本与对接经纪人`}
          </p>
        </div>
        <Pill tone={confirmed ? "green" : rejected ? "red" : "red"}>{confirmed ? "已确认" : rejected ? "已驳回" : "待确认"}</Pill>
      </div>
      <div className="grid gap-2 px-[15px] py-3 sm:grid-cols-3">
        <ReviewCell
          label={approvalRejected ? "审批商贷（未通过按 0）" : "实际审批商贷"}
          value={`${formatWan(approvalRejected ? 0 : approvedCommercial)} 万`}
          hint={
            approvalRejected
              ? `审批未通过 · 申请商贷 ${formatWan(appliedCommercial)} 万`
              : `${approvedHint} · 申请商贷 ${formatWan(appliedCommercial)} 万 · 商贷差额 ${diff > 0 ? "+" : ""}${formatWan(diff)} 万`
          }
          negative={!approvalRejected && diff < 0}
        />
        <ReviewCell
          label="放款条件"
          value={approvalRejected ? "—" : (order.approval?.condition ?? "—")}
          hint={approvalRejected ? "审批未通过，暂无放款条件" : "以银行批复为准"}
        />
        <ReviewCell label="成本金额" value={`${formatMoney(order.costAmount ?? 0)} 元`} hint={order.costNote || "以实际发生为准"} />
      </div>
      <div className="mx-[15px] mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-3 py-2">
        <div>
          <p className="text-[12px] text-muted-foreground">对接经纪人</p>
          <p className="mt-0.5 text-[13px] font-semibold text-foreground">{order.agentId ? order.agentName || "—" : "待补充"}</p>
        </div>
        <p className="text-[12px] text-muted-foreground">
          {order.agentId ? order.contactPhone || "未维护电话" : "业务确认时由销售补充"}
        </p>
      </div>
      <div className="px-[15px] pb-3">
        <SalesPolicySummary detail={order.salesPolicyDetail} fallback={order.salesPolicy} />
      </div>
      <div className="mx-[15px] rounded-[8px] bg-pill-amber px-3 py-2 text-[12px] leading-[1.55] text-pill-amber-ink">
        {confirmed
          ? approvalRejected
            ? "审批未通过单确认后不解锁归档、结算与绩效；跟单人可重新登记审批，重新登记通过后须重新确认。"
            : "业务确认已确认，归档、结算与绩效已解锁。"
          : rejected
            ? "驳回后不取消订单、不阻塞放款；跟单人修正后重新提交，销售需再次确认。"
            : "业务确认未完成不阻塞放款，但会阻塞归档、结算与绩效；销售端仅展示银行简称、实际审批金额、放款条件、销售政策、成本与对接经纪人。"}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-[15px] py-2.5">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
          <span>销售可见：{bankName(order.bankShort)}</span>
          <span>实际商贷 {formatWan(approvedCommercial)} 万</span>
          <span>成本 {formatMoney(order.costAmount ?? 0)} 元</span>
          <span>对接人 {order.agentId ? order.agentName || "—" : "待补充"}</span>
          {order.salesPolicyDetail ? <span>政策 {formatMoney(order.salesPolicyDetail.amount)} 元</span> : null}
        </div>
        <div className="flex gap-2">
          {canBusinessConfirm ? (
            <Link
              href={`/sales/orders/${order.key}`}
              className="inline-flex h-[34px] items-center rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              去业务确认
            </Link>
          ) : (
            <Link
              href={`/sales/orders/${order.key}`}
              className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              销售端预览
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

function ReviewCell({ label, value, hint, negative = false }: { label: string; value: string; hint: string; negative?: boolean }) {
  return (
    <div className="rounded-[8px] border border-border bg-card px-3 py-2.5">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-[16px] font-semibold", negative ? "text-primary-text" : "text-foreground")}>{value}</p>
      <p className={cn("mt-0.5 text-[12px]", negative ? "text-primary-text" : "text-muted-foreground")}>{hint}</p>
    </div>
  );
}
