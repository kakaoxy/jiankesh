"use client";

import { CircleAlert } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { cn } from "@/lib/utils";
import { formatMoney, formatRate, formatWan, resolveSplitAmounts, salesPolicyOptionLabel, salesPolicySideLabel } from "@/lib/orders/presentation";
import { ModalRow } from "@/components/custom/orders/sales-review-parts";
import type { Order } from "@/lib/orders/types";

export const REVIEW_REASONS = ["实际金额不符", "成本金额有误", "放款条件需调整"];

export function SalesReviewDialogs({
  order,
  approved,
  condition,
  cost,
  agentLabel,
  agentPhone,
  confirmOpen,
  setConfirmOpen,
  rejectOpen,
  setRejectOpen,
  confirm,
  reject,
  rejectReason,
  setRejectReason,
  rejectError,
  setRejectError,
  submitting = false,
  submitError = null,
}: {
  order: Order;
  approved: number;
  condition: string;
  cost: number;
  agentLabel: string;
  agentPhone?: string;
  confirmOpen: boolean;
  setConfirmOpen: (open: boolean) => void;
  rejectOpen: boolean;
  setRejectOpen: (open: boolean) => void;
  confirm: () => void;
  reject: () => void;
  rejectReason: string;
  setRejectReason: (value: string) => void;
  rejectError: string;
  setRejectError: (value: string) => void;
  submitting?: boolean;
  submitError?: string | null;
}) {
  const approvalSplit = resolveSplitAmounts(
    order.loanMethod,
    approved,
    order.approvalCommercialAmount,
    order.approvalFundAmount,
  );
  return (
    <>
      <OverlayPanel
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="确认业务确认？"
        description="确认后以下四项将锁定，并解锁归档、结算与绩效。"
        showClose
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmOpen(false)} disabled={submitting} className="inline-flex h-9 items-center rounded-[6px] border border-border-strong bg-card px-3 text-[12px] font-semibold text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-45">再看看</button>
            <ActionButton onClick={confirm} disabled={submitting}>{submitting ? "提交中…" : "确认无误"}</ActionButton>
          </div>
        }
      >
        <div className="space-y-0">
          <ModalRow label="订单编号" value={order.orderNo} mono />
          <ModalRow
            label="实际审批商贷"
            value={
              approvalSplit.commercial === undefined
                ? "—"
                : `${formatWan(approvalSplit.commercial)} 万`
            }
            strong
          />
          <ModalRow
            label="实际审批公积金"
            value={
              approvalSplit.fund === undefined ? "—" : `${formatWan(approvalSplit.fund)} 万`
            }
          />
          <ModalRow label="实际审批总额" value={`${formatWan(approved)} 万`} />
          <ModalRow label="放款条件" value={condition} />
          <ModalRow label="成本金额" value={`${formatWan(cost)} 元`} />
          <ModalRow label="对接经纪人" value={agentPhone ? `${agentLabel} · ${agentPhone}` : agentLabel} strong />
        </div>
        <div className="mt-3 border-t border-divider-users/70 pt-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-[10px] font-semibold text-foreground">销售政策</p>
            <p className="text-[8.5px] text-muted-foreground">签单确认锁定 · 只读，不随本次确认改变</p>
          </div>
          {order.salesPolicyDetail ? (
            <div className="mt-1">
              <ModalRow
                label="政策类型"
                value={`${salesPolicySideLabel(order.salesPolicyDetail.side)} ${formatRate(order.salesPolicyDetail.rate)}${
                  order.salesPolicyDetail.pubSubsidy && order.salesPolicyDetail.pubSubsidyRate !== null
                    ? ` · 含对公补贴 ${formatRate(order.salesPolicyDetail.pubSubsidyRate)}`
                    : ""
                }`}
              />
              <ModalRow
                label="阶段政策"
                value={salesPolicyOptionLabel(order.salesPolicyDetail.stageMode, order.salesPolicyDetail.stageValue)}
              />
              <ModalRow
                label="特别政策"
                value={salesPolicyOptionLabel(order.salesPolicyDetail.specialMode, order.salesPolicyDetail.specialValue)}
              />
              <ModalRow label="销售政策合计" value={`${formatMoney(order.salesPolicyDetail.amount)} 元`} strong />
            </div>
          ) : (
            <p className="mt-1 text-[10.5px] font-medium text-foreground">{order.salesPolicy?.trim() || "待补充"}</p>
          )}
        </div>
        {submitError ? <p className="mt-2 rounded-[7px] border border-primary-border bg-[#fff9f8] px-3 py-2 text-[10px] leading-[1.55] text-[#990000]">{submitError}</p> : null}
        <div className="mt-3 flex items-start gap-2 rounded-[7px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2 text-[9px] leading-[1.55] text-[#8a5300]">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          确认后将锁定实际审批金额、放款条件、成本与对接经纪人，并解锁归档、结算与绩效；如需修改，请联系跟单人更正登记。
        </div>
      </OverlayPanel>

      <OverlayPanel
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        title="驳回业务确认"
        description={`订单 ${order.orderNo} · 驳回不会取消订单，也不影响放款登记。`}
        showClose
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectOpen(false)} disabled={submitting} className="inline-flex h-9 items-center rounded-[6px] border border-border-strong bg-card px-3 text-[12px] font-semibold text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-45">取消</button>
            <ActionButton onClick={reject} disabled={submitting}>{submitting ? "提交中…" : "提交驳回"}</ActionButton>
          </div>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {REVIEW_REASONS.map((reason) => (
            <button
              key={reason}
              type="button"
              onClick={() => {
                setRejectReason(reason);
                setRejectError("");
              }}
              className={cn(
                "h-7 rounded-full border px-2.5 text-[10px]",
                rejectReason === reason
                  ? "border-primary bg-primary-soft text-primary-text"
                  : "border-border bg-card text-muted-foreground hover:border-border-hover",
              )}
            >
              {reason}
            </button>
          ))}
        </div>
        <label htmlFor="reject-reason" className="mt-3 block text-[11px] font-medium text-foreground">
          驳回原因 <span className="text-primary-text">*</span>
        </label>
        <textarea
          id="reject-reason"
          value={rejectReason}
          maxLength={200}
          rows={3}
          onChange={(event) => {
            setRejectReason(event.target.value);
            setRejectError("");
          }}
          placeholder="请说明需要跟单人修正的内容，例如：实际审批金额与银行批复不一致。"
          aria-invalid={Boolean(rejectError)}
          className="mt-1.5 w-full resize-y rounded-[6px] border border-input bg-card px-3 py-2 text-xs leading-[1.5] text-foreground placeholder:text-text-faint focus:border-primary focus:ring-[3px] focus:ring-primary/12 focus:outline-none aria-invalid:border-destructive"
        />
        {rejectError ? <p className="mt-1 text-[11px] text-destructive">{rejectError}</p> : null}
        {submitError ? <p className="mt-1 rounded-[7px] border border-primary-border bg-[#fff9f8] px-3 py-2 text-[10px] leading-[1.55] text-[#990000]">{submitError}</p> : null}
        <div className="mt-2 flex items-start gap-2 rounded-[7px] border border-primary-border bg-[#fff9f8] px-3 py-2 text-[9px] leading-[1.55] text-[#990000]">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          驳回后跟单人需更正并重新提交；订单不会取消，放款登记不受影响。
        </div>
      </OverlayPanel>
    </>
  );
}
