"use client";

import { AlertTriangle, Lock } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { BranchCombobox, type BranchOption } from "@/components/custom/orders/branch-combobox";
import { KV } from "@/components/custom/orders/order-ui";
import { phaseLabel } from "@/lib/orders/lifecycle";
import type { LoanOfficerResponse } from "@/lib/api/loan-officers";
import type { Order } from "@/lib/orders/types";

export function OrderDetailDialogs({
  order,
  orderNo,
  reassignOpen,
  onReassignOpenChange,
  reassignBranchOptions,
  targetBranch,
  onTargetBranchChange,
  targetOfficer,
  onTargetOfficerChange,
  officers,
  reason,
  onReasonChange,
  reassigning,
  onSubmitReassign,
  cancelOpen,
  onCancelOpenChange,
  cancelReason,
  onCancelReasonChange,
  cancelSubmitting,
  onSubmitCancel,
  completeOpen,
  onCompleteOpenChange,
  completeSubmitting,
  onSubmitComplete,
}: {
  order: Order;
  orderNo: string;
  reassignOpen: boolean;
  onReassignOpenChange: (open: boolean) => void;
  reassignBranchOptions: BranchOption[];
  targetBranch: string;
  onTargetBranchChange: (next: string | null) => void;
  targetOfficer: string;
  onTargetOfficerChange: (next: string) => void;
  officers: LoanOfficerResponse[];
  reason: string;
  onReasonChange: (next: string) => void;
  reassigning: boolean;
  onSubmitReassign: () => void | Promise<void>;
  cancelOpen: boolean;
  onCancelOpenChange: (open: boolean) => void;
  cancelReason: string;
  onCancelReasonChange: (next: string) => void;
  cancelSubmitting: boolean;
  onSubmitCancel: () => void | Promise<void>;
  completeOpen: boolean;
  onCompleteOpenChange: (open: boolean) => void;
  completeSubmitting: boolean;
  onSubmitComplete: () => void | Promise<void>;
}) {
  return (
    <>
      <OverlayPanel
        open={reassignOpen}
        onOpenChange={onReassignOpenChange}
        title="申请改派签单机构？"
        icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => onReassignOpenChange(false)}>
              取消
            </ActionButton>
            <ActionButton onClick={() => void onSubmitReassign()} disabled={reassigning}>
              {reassigning ? "提交中…" : "提交改派申请"}
            </ActionButton>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <div className="space-y-1">
            <p className="text-[12px] text-muted-foreground">新签单机构 *</p>
            <BranchCombobox
              id="reassign-branch"
              ariaLabel="新签单机构"
              branches={reassignBranchOptions}
              value={targetBranch || null}
              onChange={onTargetBranchChange}
            />
          </div>
          <div className="space-y-1">
            <p className="text-[12px] text-muted-foreground">新信贷员 *</p>
            <select
              className="h-9 w-full rounded-[8px] border border-border bg-card px-2 text-[12px]"
              value={targetOfficer}
              onChange={(event) => onTargetOfficerChange(event.target.value)}
            >
              <option value="">请选择新信贷员</option>
              {officers
                .filter((item) => String(item.branch_id) === targetBranch)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.phone}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-1">
            <p className="text-[12px] text-muted-foreground">改派原因 *</p>
            <textarea
              className="min-h-20 w-full rounded-[8px] border border-border bg-card px-2 py-2 text-[12px]"
              value={reason}
              maxLength={200}
              onChange={(event) => onReasonChange(event.target.value)}
              placeholder="说明改派原因，提交后由跟单主管审批。"
            />
          </div>
          <KV label="订单编号">{orderNo}</KV>
          <KV label="当前机构">{order.bankFull ?? "—"}</KV>
          <KV label="当前状态">{phaseLabel(order)}</KV>
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-[8px] bg-pill-amber px-3 py-2.5 text-[12px] leading-[1.6] text-pill-amber-ink">
          <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            已签单订单改派需跟单主管审批；改派后需重新确认签单信息与成本，已生成订单编号不变。审批通过后原放款条件与业务确认状态将被重置。
          </span>
        </div>
      </OverlayPanel>

      <OverlayPanel
        open={cancelOpen}
        onOpenChange={onCancelOpenChange}
        title="取消该订单？"
        icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
        submitting={cancelSubmitting}
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => onCancelOpenChange(false)} disabled={cancelSubmitting}>
              返回
            </ActionButton>
            <ActionButton onClick={() => void onSubmitCancel()} disabled={cancelSubmitting}>
              {cancelSubmitting ? "取消中…" : "确认取消订单"}
            </ActionButton>
          </>
        }
      >
        <p className="text-[13px] leading-[1.7] text-muted-foreground">
          仅未签单确认的订单可取消；取消后订单进入终态，不能再派单、签单或登记审批。取消原因会展示在订单详情并写入事件与审计。
        </p>
        <div className="mt-3 space-y-1">
          <p className="text-[12px] text-muted-foreground">取消原因 *（2-200 字）</p>
          <textarea
            className="min-h-20 w-full rounded-[8px] border border-border bg-card px-2 py-2 text-[12px]"
            value={cancelReason}
            maxLength={200}
            onChange={(event) => onCancelReasonChange(event.target.value)}
            placeholder="例如：客户取消办理、预约信息有误。"
          />
        </div>
      </OverlayPanel>

      <OverlayPanel
        open={completeOpen}
        onOpenChange={onCompleteOpenChange}
        title="完结该订单？"
        icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
        submitting={completeSubmitting}
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => onCompleteOpenChange(false)} disabled={completeSubmitting}>
              返回
            </ActionButton>
            <ActionButton onClick={() => void onSubmitComplete()} disabled={completeSubmitting}>
              {completeSubmitting ? "完结中…" : "确认完结"}
            </ActionButton>
          </>
        }
      >
        <p className="text-[13px] leading-[1.7] text-muted-foreground">
          仅已放款且业务确认通过的订单可完结。完结后订单进入终态，不能再修改审批、放款、业务确认或上传附件。
        </p>
      </OverlayPanel>
    </>
  );
}
