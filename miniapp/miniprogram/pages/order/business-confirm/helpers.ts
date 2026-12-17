/**
 * 业务确认（032 §5.5）纯函数：商户账本草稿 ↔ 提交载荷、政策预览、销售积分只读展示。
 * 账本契约由 OpenAPI 生成（MP-01），本文件不手写接口字段。
 */
import type { components } from "../../../../types/api";
import { formatPoints, formatRate, formatWan, formatYuan } from "../../../utils/format";
import type { Order } from "../../../utils/order";

export type MerchantLedger = components["schemas"]["MerchantLedgerResponse"];
export type MerchantLedgerPayload = components["schemas"]["MerchantLedgerUpdate"];

export interface PolicyForm {
  points_rate: string;
  stage_enabled: boolean;
  stage_amount: string;
  special_enabled: boolean;
  special_amount: string;
  adjust_direction: "increase" | "decrease";
  adjust_amount: string;
}

export interface PolicyCalcRow {
  key: string;
  label: string;
  sub: string;
  value: string;
}

export interface PolicyPreview {
  rows: PolicyCalcRow[];
  total: string;
  baseText: string;
}

export interface SalesPolicyView {
  visible: boolean;
  rows: { key: string; label: string; value: string }[];
  total: string;
}

export function policyFromLedger(ledger: MerchantLedger | null): PolicyForm {
  if (!ledger || !ledger.has_policy) {
    return {
      points_rate: "",
      stage_enabled: false,
      stage_amount: "",
      special_enabled: false,
      special_amount: "",
      adjust_direction: "increase",
      adjust_amount: "",
    };
  }
  return {
    points_rate: formatRate(ledger.points_rate) === "—" ? "" : formatRate(ledger.points_rate),
    stage_enabled: ledger.stage_enabled,
    stage_amount: ledger.stage_enabled ? ledger.stage_amount : "",
    special_enabled: ledger.special_enabled,
    special_amount: ledger.special_enabled ? ledger.special_amount : "",
    adjust_direction: ledger.adjust_direction === "decrease" ? "decrease" : "increase",
    adjust_amount: ledger.adjust_amount === "0" ? "" : ledger.adjust_amount,
  };
}

function decimalOk(value: string, maxDecimals: number): boolean {
  if (!value.trim()) {
    return true;
  }
  const pattern = new RegExp(`^\\d+(\\.\\d{1,${maxDecimals}})?$`);
  return pattern.test(value.trim());
}

export function validatePolicy(policy: PolicyForm): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!decimalOk(policy.points_rate, 3)) {
    errors.points_rate = "点数最多 3 位小数";
  } else if (policy.points_rate.trim() && Number(policy.points_rate) > 1000) {
    errors.points_rate = "点数不能超过 1000‰";
  }
  if (policy.stage_enabled && !decimalOk(policy.stage_amount, 2)) {
    errors.stage_amount = "阶段金额最多 2 位小数";
  }
  if (policy.special_enabled && !decimalOk(policy.special_amount, 2)) {
    errors.special_amount = "特别金额最多 2 位小数";
  }
  if (!decimalOk(policy.adjust_amount, 2)) {
    errors.adjust_amount = "调整金额最多 2 位小数";
  }
  return errors;
}

export function buildLedgerPayload(policy: PolicyForm): MerchantLedgerPayload {
  const adjust = policy.adjust_amount.trim() || "0";
  return {
    points_rate: policy.points_rate.trim() || "0",
    stage_enabled: policy.stage_enabled,
    stage_amount: policy.stage_enabled ? policy.stage_amount.trim() || "0" : "0",
    special_enabled: policy.special_enabled,
    special_amount: policy.special_enabled ? policy.special_amount.trim() || "0" : "0",
    adjust_direction: Number(adjust) > 0 ? policy.adjust_direction : "none",
    adjust_amount: adjust,
  };
}

/** 商贷基数：放款后取实际放款商贷额，未放款取当前商贷额（§6.3 / 033 口径）。 */
export function commercialBase(order: Order): string {
  if (
    (order.stage === "disbursed" || order.stage === "done") &&
    order.disbursement_commercial_amount
  ) {
    return order.disbursement_commercial_amount;
  }
  if (order.commercial_loan_amount) {
    return order.commercial_loan_amount;
  }
  if (order.loan_method === "商贷" && order.loan_amount) {
    return order.loan_amount;
  }
  return "0";
}

export function computePolicyPreview(order: Order, policy: PolicyForm): PolicyPreview {
  const baseYuan = commercialBase(order);
  const rate = Number(policy.points_rate || 0);
  const hasBase = Boolean(baseYuan) && Number(baseYuan) > 0;
  const base = hasBase ? Math.round((Number(baseYuan) * rate) / 10) / 100 : 0;
  const stage = policy.stage_enabled ? Number(policy.stage_amount || 0) : 0;
  const special = policy.special_enabled ? Number(policy.special_amount || 0) : 0;
  const adjustRaw = Number(policy.adjust_amount || 0);
  const adjust =
    policy.adjust_direction === "decrease" ? -Math.abs(adjustRaw) : Math.abs(adjustRaw);
  const total = base + stage + special + adjust;
  const rows: PolicyCalcRow[] = [
    {
      key: "base",
      label: "基础点数",
      sub: hasBase ? `${formatWan(baseYuan)} 万 × ${policy.points_rate || "0"}‰` : "没有可算的商贷",
      value: hasBase ? `${formatYuan(base)} 元` : "—",
    },
    {
      key: "stage",
      label: "阶段政策",
      sub: policy.stage_enabled ? "享受" : "不享受",
      value: policy.stage_enabled ? `+${formatYuan(stage)} 元` : "0 元",
    },
    {
      key: "special",
      label: "特别政策",
      sub: policy.special_enabled ? "享受" : "不享受",
      value: policy.special_enabled ? `+${formatYuan(special)} 元` : "0 元",
    },
    {
      key: "adjust",
      label: "手动调整",
      sub: adjust === 0 ? "不调整" : policy.adjust_direction === "decrease" ? "减少" : "增加",
      value: adjust === 0 ? "0 元" : `${adjust > 0 ? "+" : "-"}${formatYuan(Math.abs(adjust))} 元`,
    },
  ];
  return {
    rows,
    total: `${formatYuan(total)} 元`,
    baseText: hasBase ? `${formatWan(baseYuan)} 万` : "—",
  };
}

function policyItemText(mode: "amount" | "ratio" | null, value: string | null): string {
  if (!mode || !value) {
    return "";
  }
  if (mode === "amount") {
    return formatPoints(value, { perOrder: true });
  }
  return `${formatRate(value)}‰`;
}

/** 我的积分（签单锁定快照，只读；缺失时显示「政策待解析」，不显示 0 假数）。 */
export function salesPolicyView(order: Order): SalesPolicyView {
  const hasSnapshot = Boolean(
    order.sales_policy_amount || order.sales_policy_side || order.sales_policy,
  );
  if (!hasSnapshot) {
    return { visible: false, rows: [], total: "政策待解析" };
  }
  const sideText =
    order.sales_policy_side === "pub"
      ? "对公"
      : order.sales_policy_side === "pri"
        ? "对私"
        : "政策待解析";
  const rateText = order.sales_policy_rate ? `${formatRate(order.sales_policy_rate)}‰` : "";
  const stageText = policyItemText(order.sales_stage_mode, order.sales_stage_value);
  const specialText = policyItemText(order.sales_special_mode, order.sales_special_value);
  const stageSpecial = [stageText, specialText].filter(Boolean).join(" · ") || "不享受";
  const rows: SalesPolicyView["rows"] = [
    { key: "side", label: "怎么拿钱", value: rateText ? `${sideText} ${rateText}` : sideText },
  ];
  if (order.sales_pub_subsidy) {
    rows.push({
      key: "subsidy",
      label: "历史对公补贴",
      value: order.sales_pub_subsidy_rate
        ? `${formatRate(order.sales_pub_subsidy_rate)}‰`
        : "有",
    });
  }
  rows.push({ key: "stage", label: "阶段和特别", value: stageSpecial });
  return {
    visible: true,
    rows,
    total: order.sales_policy_amount ? formatPoints(order.sales_policy_amount) : "政策待解析",
  };
}
