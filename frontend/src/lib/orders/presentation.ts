// 订单展示口径：状态文案/颜色映射与编号展示。
import type {
  BusinessConfirmStatus,
  LoanMethod,
  OrderStage,
  SalesPolicyChoice,
  SalesPolicySide,
  Supervision,
} from "./types";

export const MISSING_CLIENT_NAME = "未填写";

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

export type SplitAmounts = {
  commercial?: number;
  fund?: number;
};

/** 纯商贷/纯公积金按贷款方式补全拆分；组合贷原样返回，历史无拆分时保持空。 */
export function resolveSplitAmounts(
  method: LoanMethod | undefined,
  total: number | undefined,
  commercial: number | undefined,
  fund: number | undefined,
): SplitAmounts {
  if (method === "商贷") {
    const amount = commercial !== undefined && commercial > 0 ? commercial : total;
    return { commercial: amount, fund: amount === undefined ? undefined : 0 };
  }
  if (method === "公积金") {
    const amount = fund !== undefined && fund > 0 ? fund : total;
    return { commercial: amount === undefined ? undefined : 0, fund: amount };
  }
  return { commercial, fund };
}

/** 统一拆分文案；无拆分历史数据退回总额。 */
export function formatSplitSummary(split: SplitAmounts, total: number | undefined): string {
  if (split.commercial === undefined && split.fund === undefined) {
    return total === undefined ? "—" : `${formatWan(total)} 万`;
  }
  const sum = total ?? (split.commercial ?? 0) + (split.fund ?? 0);
  return `商贷 ${formatWan(split.commercial ?? 0)} 万 / 公积金 ${formatWan(split.fund ?? 0)} 万（合计 ${formatWan(sum)} 万）`;
}

/** 切换为纯贷时按当前总额重新归集，避免组合贷切换丢掉另一侧金额。 */
export function pureLoanAmounts(
  method: "商贷" | "公积金",
  commercial: number,
  fund: number,
  fallbackTotal?: number,
): { commercialAmount: string; fundAmount: string } {
  const currentTotal = commercial + fund;
  const total = currentTotal > 0 ? currentTotal : fallbackTotal;
  if (method === "商贷") {
    return {
      commercialAmount: total === undefined ? "" : String(total),
      fundAmount: "0",
    };
  }
  return {
    commercialAmount: "0",
    fundAmount: total === undefined ? "" : String(total),
  };
}

/** 费率展示：6.5‰ / 0.5‰，去掉无意义尾零。 */
export function formatRate(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return `${Number(value.toFixed(3))}‰`;
}

/** 元金额展示，默认 2 位小数；合计与分项统一使用。 */
export function formatMoney(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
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

/** 预计返佣：审批金额（万元）× 确认订单时选定的销售政策费率，保留 2 位小数。 */
export function calculateRebate(approvedAmountWan: number, policy?: string): number {
  if (!Number.isFinite(approvedAmountWan) || approvedAmountWan <= 0) return 0;
  return roundMoney(approvedAmountWan * 10000 * salesPolicyRate(policy));
}

/** 销售政策分项（元）：基础、对公补贴、阶段、特别；与后端同公式。 */
export function salesPolicyBreakdown(
  loanAmountWan: number,
  choice: SalesPolicyChoice,
): { base: number; subsidy: number; stage: number; special: number } {
  if (!Number.isFinite(loanAmountWan) || loanAmountWan <= 0) {
    return { base: 0, subsidy: 0, stage: 0, special: 0 };
  }
  const yuan = loanAmountWan * 10000;
  const base = roundMoney((yuan * choice.rate) / 1000);
  const subsidy =
    choice.pubSubsidy && choice.pubSubsidyRate !== null
      ? roundMoney((yuan * choice.pubSubsidyRate) / 1000)
      : 0;
  const stage =
    choice.stageMode === "amount"
      ? (choice.stageValue ?? 0)
      : choice.stageMode === "ratio"
        ? roundMoney((yuan * (choice.stageValue ?? 0)) / 1000)
        : 0;
  const special =
    choice.specialMode === "amount"
      ? (choice.specialValue ?? 0)
      : choice.specialMode === "ratio"
        ? roundMoney((yuan * (choice.specialValue ?? 0)) / 1000)
        : 0;
  return { base, subsidy, stage, special };
}

/** 销售政策合计（元）；分项先各自 2 位小数，再求和。 */
export function salesPolicyTotal(loanAmountWan: number, choice: SalesPolicyChoice): number {
  const parts = salesPolicyBreakdown(loanAmountWan, choice);
  return roundMoney(parts.base + parts.subsidy + parts.stage + parts.special);
}

/** 销售政策对公/对私文案。 */
export function salesPolicySideLabel(side: SalesPolicySide): string {
  return side === "pub" ? "对公" : "对私";
}

/** 阶段/特别政策展示：按单金额或按比例；未选返回“不享受”。 */
export function salesPolicyOptionLabel(
  mode: "amount" | "ratio" | null,
  value: number | null,
): string {
  if (!mode || value === null) return "不享受";
  return mode === "amount" ? `${formatMoney(value)} 元/单` : formatRate(value);
}

/** 业务日今天（yyyy-mm-dd），固定按 Asia/Shanghai 取日，与后端 today_shanghai() 对齐。 */
export { todayISO } from "../date.ts";
