// 订单展示口径：状态文案/颜色映射与编号展示。
import type {
  BusinessConfirmStatus,
  LoanMethod,
  OrderStage,
  SalesPolicyChoice,
  SalesPolicyDetail,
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

/** 万元金额求和：按 1 元精度取整，避免 0.1+0.2 的浮点尾数写进输入框或汇总文案。 */
export function sumWan(...values: number[]): number {
  return Math.round(values.reduce((sum, value) => sum + value, 0) * 1_000_000) / 1_000_000;
}

/**
 * 主展示贷款金额：商贷优先（030）。
 * - 纯商贷缺拆分时 resolveSplitAmounts 已回退总额；
 * - 组合贷/未选方式缺拆分返回 undefined，页面显示「—」，禁止把总额冒充商贷。
 */
export function primaryLoanAmount(
  method: LoanMethod | undefined,
  split: SplitAmounts,
  total: number | undefined,
): number | undefined {
  if (split.commercial !== undefined) return split.commercial;
  if (method === "商贷") return total;
  return undefined;
}

/**
 * 金额次要说明：公积金 + 合计（030）。
 * 无拆分历史数据只显示合计并标注未拆分；无任何金额时返回空串，由页面决定不渲染。
 */
export function secondaryLoanHint(split: SplitAmounts, total: number | undefined): string {
  const missing = split.commercial === undefined || split.fund === undefined;
  if (split.commercial === undefined && split.fund === undefined) {
    return total === undefined ? "" : `合计 ${formatWan(total)} 万（未拆分）`;
  }
  const fund = split.fund === undefined ? "公积金 —" : `公积金 ${formatWan(split.fund)} 万`;
  const sum = total ?? sumWan(split.commercial ?? 0, split.fund ?? 0);
  const suffix = missing ? "（未完整拆分）" : "";
  return `${fund} · 合计 ${formatWan(sum)} 万${suffix}`;
}

/** 切换为纯贷时按当前总额重新归集，避免组合贷切换丢掉另一侧金额。 */
export function pureLoanAmounts(
  method: "商贷" | "公积金",
  commercial: number,
  fund: number,
  fallbackTotal?: number,
): { commercialAmount: string; fundAmount: string } {
  const currentTotal = sumWan(commercial, fund);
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

/**
 * 预计返佣：签单时为政策预估，放款后按商贷放款额重算结算（028/033）。
 * 历史订单无结构化政策时返回 null，页面显示“—/政策待补充”，不把未知当 0。
 */
export function salesPolicyRebate(detail?: SalesPolicyDetail): number | null {
  return detail?.amount ?? null;
}

/**
 * 销售政策分项原始值（元，未舍入）。基数与后端一致取整数元（签单确认按
 * `Math.round(万 × 10000)` 传参），合计必须按原始值求和后一次舍入，
 * 与后端 compute_sales_policy_amount 的 ROUND_HALF_UP 同口径（031 审查 R2）。
 */
function salesPolicyRawParts(
  loanAmountWan: number,
  choice: SalesPolicyChoice,
): { base: number; subsidy: number; stage: number; special: number } {
  if (!Number.isFinite(loanAmountWan) || loanAmountWan <= 0) {
    return { base: 0, subsidy: 0, stage: 0, special: 0 };
  }
  const yuan = Math.round(loanAmountWan * 10000);
  const base = (yuan * choice.rate) / 1000;
  const subsidy =
    choice.pubSubsidy && choice.pubSubsidyRate !== null
      ? (yuan * choice.pubSubsidyRate) / 1000
      : 0;
  const stage =
    choice.stageMode === "amount"
      ? (choice.stageValue ?? 0)
      : choice.stageMode === "ratio"
        ? (yuan * (choice.stageValue ?? 0)) / 1000
        : 0;
  const special =
    choice.specialMode === "amount"
      ? (choice.specialValue ?? 0)
      : choice.specialMode === "ratio"
        ? (yuan * (choice.specialValue ?? 0)) / 1000
        : 0;
  return { base, subsidy, stage, special };
}

/** 销售政策分项（元，仅供展示）；合计一律用 salesPolicyTotal，不能把舍入后的分项相加。 */
export function salesPolicyBreakdown(
  loanAmountWan: number,
  choice: SalesPolicyChoice,
): { base: number; subsidy: number; stage: number; special: number } {
  const raw = salesPolicyRawParts(loanAmountWan, choice);
  return {
    base: roundMoney(raw.base),
    subsidy: roundMoney(raw.subsidy),
    stage: roundMoney(raw.stage),
    special: roundMoney(raw.special),
  };
}

/** 销售政策合计（元）：原始分项求和后一次 2 位小数舍入，与后端落库值同口径。 */
export function salesPolicyTotal(loanAmountWan: number, choice: SalesPolicyChoice): number {
  const raw = salesPolicyRawParts(loanAmountWan, choice);
  return roundMoney(raw.base + raw.subsidy + raw.stage + raw.special);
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

/** 单个销售政策标签：政策类型恒有，补贴仅享受时出现，阶段/特别用 applied 区分是否享受。 */
export type SalesPolicyTagItem = {
  key: "side" | "subsidy" | "stage" | "special";
  label: string;
  value: string;
  tone: PillTone;
  applied: boolean;
};

/**
 * 销售政策标签（031）：各页面统一“对公/对私 + 补贴 + 阶段/特别”的展示与色调，
 * 未享受的阶段/特别也输出灰色标签，回答“是否享受”，不靠颜色单独表达。
 */
export function salesPolicyTags(detail: SalesPolicyDetail): SalesPolicyTagItem[] {
  const stageApplied = detail.stageMode !== null && detail.stageValue !== null;
  const specialApplied = detail.specialMode !== null && detail.specialValue !== null;
  const tags: SalesPolicyTagItem[] = [
    {
      key: "side",
      label: salesPolicySideLabel(detail.side),
      value: formatRate(detail.rate),
      tone: detail.side === "pub" ? "violet" : "blue",
      applied: true,
    },
  ];
  if (detail.pubSubsidy && detail.pubSubsidyRate !== null) {
    tags.push({
      key: "subsidy",
      label: "对公补贴",
      value: formatRate(detail.pubSubsidyRate),
      tone: "green",
      applied: true,
    });
  }
  tags.push(
    {
      key: "stage",
      label: "阶段政策",
      value: salesPolicyOptionLabel(detail.stageMode, detail.stageValue),
      tone: stageApplied ? "green" : "grey",
      applied: stageApplied,
    },
    {
      key: "special",
      label: "特别政策",
      value: salesPolicyOptionLabel(detail.specialMode, detail.specialValue),
      tone: specialApplied ? "green" : "grey",
      applied: specialApplied,
    },
  );
  return tags;
}

/** 业务日今天（yyyy-mm-dd），固定按 Asia/Shanghai 取日，与后端 today_shanghai() 对齐。 */
export { todayISO } from "../date.ts";
