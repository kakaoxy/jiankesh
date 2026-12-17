import { hasPendingReassignment, orderPhase } from "@/lib/orders/lifecycle";
import type { Order } from "@/lib/orders/types";
import type { StepperStep } from "@/components/custom/orders/order-ui";

export function detailSteps(order: Order): StepperStep[] {
  const phase = orderPhase(order);
  const pendingReassignment = hasPendingReassignment(order);
  const confirm = order.businessConfirm ?? "pending";
  const early = phase === "dispatch" || phase === "sign" || phase === "cancelled";
  const afterApproval =
    phase === "approved_pending_confirm" ||
    phase === "approved_confirmed" ||
    phase === "approved_rejected" ||
    phase === "disbursed" ||
    phase === "done";
  const disbursed = phase === "disbursed" || phase === "done";
  const cancelled = phase === "cancelled";
  const dispatched = Boolean(order.bankFull || order.branch);

  let approvalHint = "待登记";
  if (phase === "approval_pending") approvalHint = "待登记结果";
  else if (phase === "approval_rejected") approvalHint = "审批未通过 · 待业务确认";
  else if (phase === "rejected_confirmed") approvalHint = "审批未通过 · 业务已确认";
  else if (phase === "rejected_biz_rejected") approvalHint = "审批未通过 · 业务确认驳回";
  else if (phase === "approved_pending_confirm") approvalHint = "已通过 · 待业务确认";
  else if (phase === "approved_confirmed") approvalHint = "已通过 · 业务已确认";
  else if (phase === "approved_rejected") approvalHint = "已通过 · 业务确认驳回";
  else if (disbursed) approvalHint = "已通过";

  let loanHint = "待审批";
  if (disbursed) loanHint = "已放款";
  else if (phase === "approval_rejected" || phase === "rejected_confirmed" || phase === "rejected_biz_rejected") {
    loanHint = "不可放款 · 待重新审批";
  } else if (afterApproval) loanHint = pendingReassignment ? "改派审批中" : "待登记放款";

  let archiveHint = "待处理";
  if (phase === "done") archiveHint = "已归档";
  else if (phase === "disbursed") archiveHint = confirm === "confirmed" ? "可完结" : "待业务确认";
  else if (phase === "cancelled") archiveHint = "订单已取消";
  else if (
    phase === "approval_rejected" ||
    phase === "rejected_confirmed" ||
    phase === "rejected_biz_rejected"
  ) {
    archiveHint = "审批未通过 · 锁定";
  }

  return [
    { label: "报单", hint: "预约已提交", state: "done" },
    {
      label: "派单",
      hint: cancelled
        ? dispatched
          ? "机构已分配"
          : "未派单 · 已取消"
        : phase === "dispatch"
          ? "待分配机构"
          : "机构已分配",
      state: cancelled ? (dispatched ? "done" : "on") : phase === "dispatch" ? "on" : "done",
    },
    {
      label: "签单确认",
      hint: cancelled
        ? dispatched
          ? "已取消"
          : "未开始"
        : phase === "sign"
          ? "待线下确认"
          : phase === "dispatch"
            ? "待派单"
            : "订单已成立",
      state: cancelled ? (dispatched ? "on" : "todo") : phase === "sign" ? "on" : early ? "todo" : "done",
    },
    { label: "贷款合同审批", hint: approvalHint, state: early ? "todo" : afterApproval ? "done" : "on" },
    { label: "放款", hint: loanHint, state: disbursed ? "done" : early ? "todo" : "on" },
    { label: "完结归档", hint: archiveHint, state: phase === "done" ? "done" : "todo" },
  ];
}
