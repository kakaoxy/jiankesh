// 按揭订单生命周期视图模型：把后端的 stage + approval_result + business_confirm
// 归并为一个可判定的阶段，并提供「当前阶段还能做什么」的唯一判定入口。
//
// 设计约束：
// - 纯函数，不依赖 React/DOM，便于单测与 AI 代理阅读。
// - 后端 lifecycle.py 是转换真源；本文件只做展示与入口收敛，不复制守卫文案。
// - 新增页面动作时先在这里加 action，再在页面消费，禁止页面里散落 stage 判断。

import type { BusinessConfirmStatus, Order } from "./types.ts";

/**
 * 订单对用户可见的阶段。
 * approval 阶段被拆成互斥子状态（审批未通过按业务确认拆 3 个、审批通过拆 3 个），
 * 避免列表/详情同时看到“审批通过/审批未通过”和“业务确认待办”这类自相矛盾组合。
 */
export type OrderPhase =
  | "dispatch"
  | "sign"
  | "approval_pending"
  | "approval_rejected"
  | "rejected_confirmed"
  | "rejected_biz_rejected"
  | "approved_pending_confirm"
  | "approved_confirmed"
  | "approved_rejected"
  | "disbursed"
  | "done"
  | "cancelled";

export type OrderAction =
  | "dispatch"
  | "sign"
  | "register_approval"
  | "business_confirm"
  | "disburse"
  | "request_reassignment"
  | "review_reassignment"
  | "cancel"
  | "complete"
  | "upload_attachment"
  | "maintain_transfer";

export type PhaseTone =
  | "amber"
  | "blue"
  | "violet"
  | "teal"
  | "green"
  | "grey"
  | "red"
  | "primary";

export const PHASE_LABELS: Record<OrderPhase, string> = {
  dispatch: "待派单",
  sign: "待签单确认",
  approval_pending: "待登记审批",
  approval_rejected: "审批未通过 · 待确认",
  rejected_confirmed: "审批未通过 · 已确认",
  rejected_biz_rejected: "审批未通过 · 已驳回",
  approved_pending_confirm: "待业务确认",
  approved_confirmed: "待放款",
  approved_rejected: "业务确认驳回",
  disbursed: "已放款",
  done: "已完结",
  cancelled: "已取消",
};

export const PHASE_HINTS: Record<OrderPhase, string> = {
  dispatch: "待分配签单机构",
  sign: "已分配 · 待线下确认",
  approval_pending: "已签单 · 待登记审批结果",
  approval_rejected: "审批未通过 · 待业务确认",
  rejected_confirmed: "审批未通过 · 业务已确认 · 待重新登记审批",
  rejected_biz_rejected: "审批未通过 · 业务确认被驳回 · 可撤销驳回后重提",
  approved_pending_confirm: "审批已通过 · 待业务确认",
  approved_confirmed: "业务已确认 · 待登记放款",
  approved_rejected: "业务确认被驳回 · 可撤销驳回后重提",
  disbursed: "放款已到账",
  done: "已完结归档",
  cancelled: "订单已取消",
};

export const PHASE_TONES: Record<OrderPhase, PhaseTone> = {
  dispatch: "amber",
  sign: "blue",
  approval_pending: "violet",
  approval_rejected: "red",
  rejected_confirmed: "red",
  rejected_biz_rejected: "red",
  approved_pending_confirm: "amber",
  approved_confirmed: "teal",
  approved_rejected: "red",
  disbursed: "teal",
  done: "green",
  cancelled: "grey",
};

/** 后端三个字段归一为一个阶段；未知组合按最保守的待办处理。 */
export function orderPhase(
  order: Pick<Order, "stage" | "approvalResult" | "businessConfirm">,
): OrderPhase {
  if (order.stage === "cancelled") return "cancelled";
  if (order.stage === "done") return "done";
  if (order.stage === "disbursed") return "disbursed";
  if (order.stage === "dispatch") return "dispatch";
  if (order.stage === "sign") return "sign";

  // stage === "approval"
  // 审批未通过同样进入业务确认（033 F7）：按业务确认状态细分标签，不能一律显示「审批驳回」。
  if (order.approvalResult === "rejected") {
    const rejectedConfirm: BusinessConfirmStatus = order.businessConfirm ?? "pending";
    if (rejectedConfirm === "confirmed") return "rejected_confirmed";
    if (rejectedConfirm === "rejected") return "rejected_biz_rejected";
    return "approval_rejected";
  }
  if (order.approvalResult !== "approved") return "approval_pending";

  const confirm: BusinessConfirmStatus = order.businessConfirm ?? "pending";
  if (confirm === "confirmed") return "approved_confirmed";
  if (confirm === "rejected") return "approved_rejected";
  return "approved_pending_confirm";
}

export function hasPendingReassignment(
  order: Pick<Order, "reassignments">,
): boolean {
  return (order.reassignments ?? []).some((item) => item.status === "pending");
}

/**
 * 动作准入表：页面按钮/链接只通过这里判断，不在 JSX 里写 stage 组合。
 * 说明：权限（permission）仍由后端与页面级权限组件控制，这里只表达业务阶段。
 */
export function canPerform(
  order: Pick<
    Order,
    "stage" | "approvalResult" | "businessConfirm" | "reassignments"
  >,
  action: OrderAction,
): boolean {
  const phase = orderPhase(order);
  switch (action) {
    case "dispatch":
      return phase === "dispatch";
    case "sign":
      return phase === "sign";
    case "register_approval":
      return order.stage === "approval" && order.approvalResult !== "approved";
    case "business_confirm":
      return (
        // 033 F7：审批未通过与审批通过一样进入业务确认；未通过单确认后不解锁归档/佣金。
        (order.approvalResult === "approved" || order.approvalResult === "rejected") &&
        (order.stage === "approval" || order.stage === "disbursed") &&
        (order.businessConfirm ?? "pending") !== "confirmed"
      );
    case "disburse":
      return (
        order.stage === "approval" &&
        order.approvalResult === "approved" &&
        !hasPendingReassignment(order)
      );
    case "request_reassignment":
      return (
        order.stage === "approval" &&
        !hasPendingReassignment(order)
      );
    case "review_reassignment":
      return hasPendingReassignment(order);
    case "cancel":
      return order.stage === "dispatch" || order.stage === "sign";
    case "complete":
      return order.stage === "disbursed" && order.businessConfirm === "confirmed";
    case "upload_attachment":
      return ["dispatch", "sign", "approval", "disbursed"].includes(order.stage);
    // 026：过户资料维护独立于放款登记，approval/disbursed 可写，done/cancelled 只读。
    case "maintain_transfer":
      return order.stage === "approval" || order.stage === "disbursed";
    default:
      return false;
  }
}

/** 表单是否只读：所有可写动作都失效时，页面必须渲染只读态而不是可提交表单。 */
export function isReadOnly(order: Parameters<typeof canPerform>[0]): boolean {
  return !(
    canPerform(order, "dispatch") ||
    canPerform(order, "sign") ||
    canPerform(order, "register_approval") ||
    canPerform(order, "business_confirm") ||
    canPerform(order, "disburse")
  );
}

/** 列表/详情共用的状态展示，避免“审批通过”在驳回态仍然出现。 */
export function phaseLabel(
  order: Pick<Order, "stage" | "approvalResult" | "businessConfirm">,
): string {
  return PHASE_LABELS[orderPhase(order)];
}

export function phaseHint(
  order: Pick<Order, "stage" | "approvalResult" | "businessConfirm">,
): string {
  return PHASE_HINTS[orderPhase(order)];
}

export function phaseTone(
  order: Pick<Order, "stage" | "approvalResult" | "businessConfirm">,
): PhaseTone {
  return PHASE_TONES[orderPhase(order)];
}
