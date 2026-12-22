import type { components } from "../../types/api";

export type Order = components["schemas"]["OrderResponse"];
export type WorkbenchMode = "sales" | "ops";

export type PhaseKey =
  | "dispatch"
  | "sign"
  | "approval_unapproved"
  | "approval_approved"
  | "pending_disbursement"
  | "disbursed"
  | "done"
  | "cancelled";

export type PillTone = "green" | "amber" | "blue" | "orange" | "plum" | "grey" | "red";

export interface PhaseInfo {
  key: PhaseKey | "approval_pending" | "approval_rejected" | "business_pending" | "business_rejected" | "disbursed_pending";
  /** 列表/卡片文案（按工作台）。 */
  label: string;
  /** 详情头文案（报单侧审批通过时画板用「等你确认」）。 */
  headerLabel: string;
  tone: PillTone;
  /** 时间线当前步 0–5。 */
  timelineOn: number;
  /** 已完成的步序号集合。 */
  timelineDone: number[];
}

export const TIMELINE_STEPS = ["报单", "派单", "签单", "审批", "放款", "完结"];

function buildDone(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index);
}

/** 后端真源 stage + approval_result + business_confirm 三字段归并（032 §4.7）。 */
export function resolvePhase(order: Order, mode: WorkbenchMode = "sales"): PhaseInfo {
  return resolvePhaseState(
    order.stage,
    order.approval_result,
    order.business_confirm,
    order.follow_up_id,
    mode,
  );
}

export function resolvePhaseState(
  stage: Order["stage"],
  approval_result: Order["approval_result"],
  business_confirm: Order["business_confirm"],
  followUpId: number | null = null,
  mode: WorkbenchMode = "sales",
): PhaseInfo {
  if (stage === "dispatch") {
    return {
      key: "dispatch",
      label: mode === "ops" ? "待派单" : "报单",
      headerLabel: mode === "ops" ? "待派单" : "报单",
      tone: "amber",
      timelineOn: 1,
      timelineDone: buildDone(1),
    };
  }
  if (stage === "sign") {
    return {
      key: "sign",
      label: mode === "ops" ? "待签单" : "等签单",
      headerLabel: mode === "ops" ? "待签单" : "等签单",
      tone: "orange",
      timelineOn: 2,
      timelineDone: buildDone(2),
    };
  }
  if (stage === "approval") {
    if (approval_result === "approved") {
      // 041：跟单视角不区分业务确认状态，审批通过即可登记放款。
      if (mode === "ops") {
        return {
          key: "pending_disbursement",
          label: "等放款",
          headerLabel: "等放款",
          tone: "plum",
          timelineOn: 3,
          timelineDone: buildDone(3),
        };
      }
      if (business_confirm === "confirmed") {
        return {
          key: "pending_disbursement",
          label: "等放款",
          headerLabel: "等放款",
          tone: "plum",
          timelineOn: 3,
          timelineDone: buildDone(3),
        };
      }
      if (business_confirm === "rejected") {
        return {
          key: "business_rejected",
          label: "已驳回",
          headerLabel: "已驳回",
          tone: "red",
          timelineOn: 3,
          timelineDone: buildDone(3),
        };
      }
      return {
        key: "business_pending",
        // 走到这里只剩销售视角（跟单 approved 已在上方统一返回「等放款」）。
        label: "审批通过",
        headerLabel: "等你确认",
        tone: "amber",
        timelineOn: 3,
        timelineDone: buildDone(3),
      };
    }
    if (approval_result === "rejected") {
      return {
        key: "approval_rejected",
        label: mode === "ops" ? "审批未通过" : "等你确认",
        headerLabel: mode === "ops" ? "审批未通过" : "等你确认",
        tone: "red",
        timelineOn: 3,
        timelineDone: buildDone(3),
      };
    }
    return {
      key: "approval_pending",
      label: mode === "ops" ? "等更新" : "审批中",
      headerLabel: mode === "ops" ? "等更新" : "审批中",
      tone: "blue",
      timelineOn: 3,
      timelineDone: buildDone(3),
    };
  }
  if (stage === "disbursed") {
    return {
      key: "disbursed",
      label: "已放款",
      headerLabel: "已放款",
      tone: "green",
      timelineOn: 4,
      timelineDone: buildDone(4),
    };
  }
  if (stage === "done") {
    return {
      key: "done",
      label: "已完结",
      headerLabel: "已完结",
      tone: "green",
      timelineOn: 5,
      timelineDone: buildDone(5),
    };
  }
  // cancelled：PC 规则 已派单时派单步 on，否则报单步 on。
  return {
    key: "cancelled",
    label: "已取消",
    headerLabel: "已取消",
    tone: "grey",
    timelineOn: followUpId ? 1 : 0,
    timelineDone: [],
  };
}

export function pillClass(tone: PillTone): string {
  return `pill pill-${tone}`;
}

/** 首页/列表阶段筛选（032 §5.1 / §5.17）。 */
export interface PhaseFilter {
  key: string;
  label: string;
  phase?: PhaseKey;
}

export function salesPhaseFilters(): PhaseFilter[] {
  return [
    { key: "all", label: "全部" },
    { key: "dispatch", label: "报单", phase: "dispatch" },
    { key: "sign", label: "派单", phase: "sign" },
    { key: "sign_approval", label: "签单", phase: "approval_unapproved" },
    { key: "approval", label: "审批", phase: "approval_approved" },
    { key: "disbursed", label: "放款", phase: "disbursed" },
    { key: "done", label: "已完结", phase: "done" },
  ];
}

export function opsPhaseFilters(): PhaseFilter[] {
  return [
    { key: "all", label: "全部" },
    { key: "dispatch", label: "等派单", phase: "dispatch" },
    { key: "sign", label: "等签单", phase: "sign" },
    { key: "approval", label: "等更新", phase: "approval_unapproved" },
    { key: "pending_disbursement", label: "等放款", phase: "pending_disbursement" },
    { key: "done", label: "已完结", phase: "done" },
    { key: "cancelled", label: "已取消", phase: "cancelled" },
  ];
}

/** 动作准入（032 §4.7，与 PC canPerform 同表）。 */
export function canDispatch(order: Order): boolean {
  return order.stage === "dispatch";
}

export function canSignConfirm(order: Order): boolean {
  return order.stage === "sign";
}

export function canRegisterApproval(order: Order): boolean {
  return order.stage === "approval" && order.approval_result !== "approved";
}

export function canBusinessConfirm(order: Order): boolean {
  return (
    (order.stage === "approval" || order.stage === "disbursed") &&
    (order.approval_result === "approved" || order.approval_result === "rejected") &&
    order.business_confirm === "pending"
  );
}

export function canRegisterDisbursement(order: Order): boolean {
  if (order.stage !== "approval" || order.approval_result !== "approved") {
    return false;
  }
  // 041：业务确认不阻塞放款；待审改派仍按 lifecycle 拦截（与 PC/后端一致）。
  return !(order.reassignments || []).some((item) => item.status === "pending");
}

export function canComplete(order: Order): boolean {
  return order.stage === "disbursed" && order.business_confirm === "confirmed";
}

export function canCancel(order: Order): boolean {
  return order.stage === "dispatch" || order.stage === "sign";
}

/** 附件/过户维护可编辑阶段（032 §4.7 末段）。 */
export function canMaintainTransfer(order: Order, mode: WorkbenchMode): boolean {
  if (order.stage === "done" || order.stage === "cancelled") {
    return false;
  }
  if (mode === "sales") {
    return order.stage === "approval" || order.stage === "disbursed";
  }
  return order.stage === "approval" || order.stage === "disbursed";
}

/** 贷款方式短标签。 */
export function loanMethodShort(method: string | null | undefined): string {
  if (method === "组合贷") {
    return "组合贷";
  }
  if (method === "公积金") {
    return "公积金";
  }
  return "商贷";
}

/** 主金额：商贷；纯公积金按 030 口径显示 —（返回 null）。 */
export function mainCommercialAmount(order: Order): string | null {
  if (order.loan_method === "公积金") {
    return null;
  }
  return order.commercial_loan_amount ?? null;
}

/** 过户维护进度 0–3。 */
export function maintainedCount(order: Order): number {
  return order.transfer_maintenance ? order.transfer_maintenance.maintained_count : 0;
}

/** 审批通过日期（用于卡片文案）。 */
export function approvalDateLabel(order: Order): string {
  return order.approval_date || "";
}

/** 订单列表关键字：未签单显示预约单号。 */
export function orderDisplayNo(order: Order): string {
  return order.order_no || "还没编号";
}

/** 与报单微信提醒对账的预约单号文案（061）；签单前后都展示。 */
export function appointmentNoText(order: Pick<Order, "appointment_no">): string {
  return order.appointment_no ? `预约单号 ${order.appointment_no}` : "";
}

/** 阶段动作名（与 pages/order/* 页面一一对应）。 */
export type StageActionName =
  | "dispatch"
  | "sign-confirm"
  | "approval"
  | "disbursement"
  | "transfer";

export function orderDetailPath(orderId: number | string, mode: WorkbenchMode): string {
  return `/pages/order/detail/index?id=${orderId}&mode=${mode}`;
}

/**
 * 动作完成后的落点（038 D5）：做完这一步就进下一阶段页面，没有可做的下一步回订单详情。
 * 批复成功后要等销售业务确认，登记批复/过户维护都落到详情，避免自跳同页。
 */
export function pathAfterStageAction(
  action: StageActionName,
  order: Order,
  mode: WorkbenchMode,
): string {
  if (mode === "ops") {
    if (action === "dispatch") {
      return `/pages/order/sign-confirm/index?id=${order.id}`;
    }
    if (action === "sign-confirm") {
      return `/pages/order/approval/index?id=${order.id}`;
    }
    if (action === "disbursement") {
      return `/pages/order/transfer/index?id=${order.id}&mode=ops`;
    }
  }
  return orderDetailPath(order.id, mode);
}

/** 上一页是否就是同一单的详情页（详情 → 动作页 → 详情 的返回链）。 */
function previousIsSameOrderDetail(orderId: number | string): boolean {
  const pages = getCurrentPages();
  if (pages.length < 2) {
    return false;
  }
  const previous = pages[pages.length - 2] as { route?: string; options?: { id?: string } };
  if (previous.route !== "pages/order/detail/index") {
    return false;
  }
  return (previous.options?.id || "").trim() === String(orderId);
}

/** 成功后替换当前页跳下一阶段；目标页打不开时兜底回详情（避免停在已完成页）。 */
export function goAfterStageAction(
  action: StageActionName,
  order: Order,
  mode: WorkbenchMode,
): void {
  const detailPath = orderDetailPath(order.id, mode);
  if (pathAfterStageAction(action, order, mode) === detailPath) {
    if (previousIsSameOrderDetail(order.id)) {
      // 批复/过户从详情进来：回退复用已有详情页（其 onShow 会静默刷新），
      // 否则栈里会留下两张同一单详情，用户要按两次返回。
      wx.navigateBack({ fail: () => wx.redirectTo({ url: detailPath }) });
      return;
    }
  }
  wx.redirectTo({
    url: pathAfterStageAction(action, order, mode),
    fail: () =>
      wx.redirectTo({
        url: detailPath,
        fail: () => wx.showToast({ title: "动作已完成，返回列表查看", icon: "none" }),
      }),
  });
}
