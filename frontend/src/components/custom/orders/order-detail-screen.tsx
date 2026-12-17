"use client";

import { useState } from "react";

import { SalesAllocationCard } from "@/components/custom/orders/sales-allocation-card";
import { useToast } from "@/components/custom/toast";
import { OrderLoadState, OrderStepper } from "@/components/custom/orders/order-ui";
import {
  downPaymentPercent,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  salesPolicyRebate,
  secondaryLoanHint,
} from "@/lib/orders/presentation";
import { hasPendingReassignment, canPerform } from "@/lib/orders/lifecycle";
import { canAccessBusinessConfirm } from "@/lib/orders/sales-allocation";
import { cancelOrder, completeOrder, requestReassignmentRequest, reviewReassignmentRequest } from "@/lib/orders/api";
import { fetchRoster, type BankRosterItem } from "@/lib/api/banks";
import { fetchLoanOfficers, type LoanOfficerResponse } from "@/lib/api/loan-officers";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { BranchOption } from "@/components/custom/orders/branch-combobox";
import { OrderDetailHeader } from "@/components/custom/orders/order-detail-header";
import { BusinessConfirmCard } from "@/components/custom/orders/order-detail-business-confirm";
import { OrderDetailMainPanels, OrderDetailAside } from "@/components/custom/orders/order-detail-sections";
import { OrderDetailDialogs } from "@/components/custom/orders/order-detail-dialogs";
import { detailSteps } from "@/components/custom/orders/order-detail-steps";

export function OrderDetailScreen({
  orderKey,
  canUpdate = true,
  canDispatch = false,
  canSalesConfirm = false,
  canEditSalesAllocation = false,
  currentUserId,
}: {
  orderKey: string;
  canUpdate?: boolean;
  canDispatch?: boolean;
  canSalesConfirm?: boolean;
  canEditSalesAllocation?: boolean;
  currentUserId?: number;
}) {
  const { status, order, error, refreshing, refresh } = useOrderDetail(orderKey);
  const { toast } = useToast();
  const [reassignOpen, setReassignOpen] = useState(false);
  const [branches, setBranches] = useState<BankRosterItem[]>([]);
  const [officers, setOfficers] = useState<LoanOfficerResponse[]>([]);
  const [targetBranch, setTargetBranch] = useState("");
  const [targetOfficer, setTargetOfficer] = useState("");
  const [reason, setReason] = useState("");
  const [reassigning, setReassigning] = useState(false);
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [completeOpen, setCompleteOpen] = useState(false);
  const cancelSubmission = useSubmission();
  const completeSubmission = useSubmission();

  if (status !== "ready" || !order || order.id === undefined) {
    return (
      <OrderLoadState
        status={status === "ready" ? "not_found" : status}
        error={error}
        onRetry={() => void refresh()}
        backHref="/orders"
      />
    );
  }

  const currentOrderId = order.id;
  const orderNo = order.orderNo ?? order.key;
  // 改派机构来自 roster；映射成组合框字段，支持按银行简称/支行/全称/区域模糊筛选。
  const reassignBranchOptions: BranchOption[] = branches.map((item) => ({
    id: String(item.branch_id),
    shortName: item.bank_short_name || item.bank_name,
    branch: item.branch_name,
    fullName: item.full_name,
    region: [item.city, item.district].filter(Boolean).join(" · ") || "未填写",
  }));
  const approved = order.approvedAmount ?? order.approval?.amount ?? order.amount;
  const appliedSplit = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  const approvalSplit = resolveSplitAmounts(
    order.loanMethod,
    approved,
    order.approvalCommercialAmount,
    order.approvalFundAmount,
  );
  const disbursementTotal = order.disbursement?.amount;
  const disbursementSplit = resolveSplitAmounts(
    order.loanMethod,
    disbursementTotal,
    order.disbursementCommercialAmount,
    order.disbursementFundAmount,
  );
  const appliedCommercial = primaryLoanAmount(order.loanMethod, appliedSplit, order.amount);
  const approvedCommercial = primaryLoanAmount(order.loanMethod, approvalSplit, approved);
  const disbursedCommercial = primaryLoanAmount(
    order.loanMethod,
    disbursementSplit,
    disbursementTotal,
  );
  const appliedHint = secondaryLoanHint(appliedSplit, order.amount);
  const approvedHint = secondaryLoanHint(approvalSplit, approved);
  const disbursedHint = secondaryLoanHint(disbursementSplit, disbursementTotal);
  const downPayment = downPaymentPercent(order.contractAmount, order.amount);
  const financeNo = order.financeOrderNo ?? "—";
  const rebate = salesPolicyRebate(order.salesPolicyDetail);
  const confirmStatus = order.businessConfirm ?? "pending";
  const approvalPassed = order.approvalResult === "approved";
  const approvalRejected = order.approvalResult === "rejected";
  const rejectedConfirmStatus = order.businessConfirm ?? "pending";
  const approvalSummary = approvalPassed
    ? `审批商贷 ${formatWan(approvedCommercial)} 万`
    : approvalRejected
      ? rejectedConfirmStatus === "confirmed"
        ? "审批未通过 · 已确认"
        : rejectedConfirmStatus === "rejected"
          ? "审批未通过 · 已驳回"
          : "审批未通过 · 待确认"
      : "审批待登记";
  const reassignmentPending = hasPendingReassignment(order);
  const canSign = canUpdate && canPerform(order, "sign");
  const canDispatchOrder = canDispatch && canPerform(order, "dispatch");
  const canRegisterApproval = canPerform(order, "register_approval");
  const canDisburse = canPerform(order, "disburse");
  const canRequestReassign = canUpdate && canPerform(order, "request_reassignment");
  const canReviewReassign = canDispatch && canPerform(order, "review_reassignment");
  const canBusinessConfirm =
    canAccessBusinessConfirm(order, {
      canConfirm: canSalesConfirm,
      canUpdate,
      currentUserId,
    }) &&
    canPerform(order, "business_confirm");
  const canCancel = canPerform(order, "cancel");
  const canComplete = canPerform(order, "complete");
  const approvalActionLabel = approvalRejected ? "重新登记审批" : "登记审批";

  async function openReassign() {
    setReassignOpen(true);
    try {
      const [roster, list] = await Promise.all([
        fetchRoster(),
        fetchLoanOfficers({ status: "active", page_size: 100 }),
      ]);
      setBranches(roster.items.filter((item) => item.status === "active"));
      setOfficers(list.items);
    } catch {
      toast({ title: "机构或信贷员加载失败", variant: "error" });
    }
  }

  async function reviewReassign(id: number, approve: boolean) {
    setReviewingId(id);
    try {
      await reviewReassignmentRequest(currentOrderId, id, approve, approve ? "同意改派" : "不同意改派");
      await refresh();
      toast({ title: approve ? "改派已通过，请重新签单确认" : "改派已驳回" });
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "改派审批失败", variant: "error" });
    } finally {
      setReviewingId(null);
    }
  }

  async function submitReassign() {
    if (!targetBranch || !targetOfficer || reason.trim().length < 2) {
      toast({ title: "请选择新机构、新信贷员，并填写至少 2 个字的原因", variant: "error" });
      return;
    }
    setReassigning(true);
    try {
      await requestReassignmentRequest(currentOrderId, {
        to_branch_id: Number(targetBranch),
        to_officer_id: Number(targetOfficer),
        reason: reason.trim(),
      });
      await refresh();
      setReassignOpen(false);
      setTargetBranch("");
      setTargetOfficer("");
      setReason("");
      toast({ title: "改派申请已提交，等待跟单主管审批" });
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "改派申请提交失败", variant: "error" });
    } finally {
      setReassigning(false);
    }
  }

  async function submitCancel() {
    const trimmed = cancelReason.trim();
    if (trimmed.length < 2) {
      toast({ title: "请填写至少 2 个字的取消原因", variant: "error" });
      return;
    }
    const result = await cancelSubmission.run(() => cancelOrder(currentOrderId, trimmed));
    if (!result.ok) {
      if (result.reason === "busy") return;
      toast({ title: result.message, variant: "error" });
      return;
    }
    await refresh();
    setCancelOpen(false);
    setCancelReason("");
    toast({ title: "订单已取消" });
  }

  async function submitComplete() {
    const result = await completeSubmission.run(() => completeOrder(currentOrderId));
    if (!result.ok) {
      if (result.reason === "busy") return;
      toast({ title: result.message, variant: "error" });
      return;
    }
    await refresh();
    setCompleteOpen(false);
    toast({ title: "订单已完结" });
  }

  async function copyOrderNo() {
    try {
      await navigator.clipboard.writeText(orderNo);
      toast({ title: `订单编号 ${orderNo} 已复制` });
    } catch {
      toast({ title: `订单编号：${orderNo}`, description: "当前浏览器不允许自动复制，请手动选择。" });
    }
  }

  function changeTargetBranch(next: string | null) {
    setTargetBranch(next ?? "");
    setTargetOfficer("");
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderDetailHeader
        order={order}
        orderNo={orderNo}
        refreshing={refreshing}
        confirmStatus={confirmStatus}
        approvalSummary={approvalSummary}
        appliedCommercial={appliedCommercial}
        appliedHint={appliedHint}
        financeNo={financeNo}
        canDispatchOrder={canDispatchOrder}
        canSign={canSign}
        canCancel={canCancel}
        canUpdate={canUpdate}
        canRequestReassign={canRequestReassign}
        canRegisterApproval={canRegisterApproval}
        canDisburse={canDisburse}
        approvalActionLabel={approvalActionLabel}
        onCopyOrderNo={copyOrderNo}
        onOpenCancel={() => setCancelOpen(true)}
        onOpenReassign={openReassign}
      />

      <OrderStepper steps={detailSteps(order)} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {approvalPassed || approvalRejected ? (
            <BusinessConfirmCard order={order} approved={approved} canBusinessConfirm={canBusinessConfirm} />
          ) : null}

          {order.orderNo ? (
            <SalesAllocationCard
              order={order}
              canManage={canEditSalesAllocation}
              currentUserId={currentUserId}
              onUpdated={refresh}
            />
          ) : null}

          <OrderDetailMainPanels
            order={order}
            orderNo={orderNo}
            financeNo={financeNo}
            approvedCommercial={approvedCommercial}
            approvedHint={approvedHint}
            disbursedCommercial={disbursedCommercial}
            disbursedHint={disbursedHint}
            appliedCommercial={appliedCommercial}
            appliedHint={appliedHint}
            downPayment={downPayment}
            rebate={rebate}
            canUpdate={canUpdate}
            canRequestReassign={canRequestReassign}
            canReviewReassign={canReviewReassign}
            reviewingId={reviewingId}
            onOpenReassign={openReassign}
            onReviewReassign={reviewReassign}
            onRefresh={refresh}
          />
        </div>

        <OrderDetailAside
          order={order}
          financeNo={financeNo}
          confirmStatus={confirmStatus}
          approvalPassed={approvalPassed}
          approvalRejected={approvalRejected}
          reassignmentPending={reassignmentPending}
          canDisburse={canDisburse}
          canUpdate={canUpdate}
          canComplete={canComplete}
          onOpenComplete={() => setCompleteOpen(true)}
        />
      </div>

      <OrderDetailDialogs
        order={order}
        orderNo={orderNo}
        reassignOpen={reassignOpen}
        onReassignOpenChange={setReassignOpen}
        reassignBranchOptions={reassignBranchOptions}
        targetBranch={targetBranch}
        onTargetBranchChange={changeTargetBranch}
        targetOfficer={targetOfficer}
        onTargetOfficerChange={setTargetOfficer}
        officers={officers}
        reason={reason}
        onReasonChange={setReason}
        reassigning={reassigning}
        onSubmitReassign={submitReassign}
        cancelOpen={cancelOpen}
        onCancelOpenChange={setCancelOpen}
        cancelReason={cancelReason}
        onCancelReasonChange={setCancelReason}
        cancelSubmitting={cancelSubmission.submitting}
        onSubmitCancel={submitCancel}
        completeOpen={completeOpen}
        onCompleteOpenChange={setCompleteOpen}
        completeSubmitting={completeSubmission.submitting}
        onSubmitComplete={submitComplete}
      />
    </div>
  );
}
