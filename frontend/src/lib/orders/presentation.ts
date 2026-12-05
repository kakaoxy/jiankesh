// 订单展示口径：状态文案/颜色映射与编号展示。
import type { BusinessConfirmStatus, OrderStage, Supervision } from "./types";

export type PillTone = "amber" | "blue" | "violet" | "teal" | "green" | "grey" | "red" | "primary";

export const STAGE_LABELS: Record<OrderStage, string> = {
  dispatch: "待派单",
  sign: "待签单确认",
  approval: "贷款合同审批通过",
  disbursed: "已放款",
  done: "已完结",
  cancelled: "已取消",
};

export const STAGE_HINTS: Record<OrderStage, string> = {
  dispatch: "待分配签单机构",
  sign: "已分配 · 待线下确认",
  approval: "待业务确认",
  disbursed: "放款已到账",
  done: "归档完成",
  cancelled: "已取消",
};

export const STAGE_TONES: Record<OrderStage, PillTone> = {
  dispatch: "amber",
  sign: "blue",
  approval: "violet",
  disbursed: "teal",
  done: "green",
  cancelled: "grey",
};

export const CONFIRM_LABELS: Record<BusinessConfirmStatus, string> = {
  pending: "待确认",
  confirmed: "已确认",
  rejected: "已驳回",
};

export const CONFIRM_TONES: Record<BusinessConfirmStatus, PillTone> = {
  pending: "amber",
  confirmed: "green",
  rejected: "red",
};

export const SUPERVISION_LABELS: Record<Supervision, string> = {
  暂不确定: "暂不确定",
  不监管: "不监管",
  纯监管: "纯监管",
  带押过户: "带押过户",
};

export function bankName(short?: string): string {
  const base = (short ?? "").trim();
  if (!base) return "未登记";
  return base.endsWith("银行") ? base : `${base}银行`;
}

export function bankBranchLabel(short?: string, branch?: string): string {
  const bank = bankName(short);
  return branch ? `${bank} · ${branch}` : bank;
}

export function formatWan(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString("zh-CN");
}

export function orderRouteKey(order: { orderNo?: string; key: string }): string {
  return order.orderNo ?? order.key;
}

export function diffRate(amount: number, approved: number | undefined): string {
  if (!approved || approved === 0) return "—";
  const rate = ((approved - amount) / amount) * 100;
  return `${rate > 0 ? "+" : ""}${rate.toFixed(1)}%`;
}

export function totalApproved(orders: { stage: OrderStage; amount: number }[]): number {
  return orders
    .filter((order) => order.stage === "approval" || order.stage === "disbursed" || order.stage === "done")
    .reduce((total, order) => total + order.amount, 0);
}

/** 浏览器本地时区的今天（yyyy-mm-dd），避免 toISOString 的 UTC 跨日偏差。 */
export function todayISO(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}
