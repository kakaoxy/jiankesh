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

/** 首付比例：合同价缺失或为 0 时返回 null，由页面显示“—”。 */
export function downPaymentPercent(contractAmount: number, loanAmount: number): number | null {
  if (!Number.isFinite(contractAmount) || contractAmount <= 0) return null;
  return ((contractAmount - loanAmount) / contractAmount) * 100;
}

/** 从「对私 7.5‰」「对公 0.63%」解析政策费率；无法解析返回 0。 */
export function salesPolicyRate(policy?: string): number {
  const match = policy?.match(/(\d+(?:\.\d+)?)\s*(‰|%)/);
  if (!match) return 0;
  const value = Number(match[1]);
  return match[2] === "‰" ? value / 1000 : value / 100;
}

/** 政策费率展示文案，保留派单时选择的「‰/%」口径；无政策返回 null。 */
export function salesPolicyRateLabel(policy?: string): string | null {
  const match = policy?.match(/(\d+(?:\.\d+)?)\s*(‰|%)/);
  return match ? `${match[1]}${match[2]}` : null;
}

/** 预计返佣：审批金额（万元）× 确认订单时选定的销售政策费率，四舍五入到元。 */
export function calculateRebate(approvedAmountWan: number, policy?: string): number {
  if (!Number.isFinite(approvedAmountWan) || approvedAmountWan <= 0) return 0;
  return Math.round(approvedAmountWan * 10000 * salesPolicyRate(policy));
}

/** 浏览器本地时区的今天（yyyy-mm-dd），避免 toISOString 的 UTC 跨日偏差。 */
export function todayISO(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}
