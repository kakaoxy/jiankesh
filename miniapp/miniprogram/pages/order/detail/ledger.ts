import {
  formatRate,
  formatShortDateTime,
  formatWan,
  formatYuan,
} from "../../../utils/format";
import type {
  CalcRow,
  MerchantLedger,
  OpLogRow,
  OrderDetail,
  PaymentRow,
  PolicyValues,
} from "./types";
import { toNumber, round2 } from "./view-common";

/** 商户账本展示与前端草稿预览（032 §5.4/§6.3）；落库值以接口 payable/paid/unpaid 为准。 */

export function moneyInput(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "";
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "";
  }
  return numeric.toFixed(2).replace(/\.?0+$/, "");
}

export function signedYuan(value: number): string {
  if (value > 0) {
    return `+${formatYuan(value)} 元`;
  }
  if (value < 0) {
    return `−${formatYuan(Math.abs(value))} 元`;
  }
  return "0 元";
}

/** 账本基础点数基数：放款后取实际放款商贷额，放款前取当前商贷额（§6.3）。 */
export function ledgerBaseAmount(order: OrderDetail): string | null {
  if (order.loan_method === "公积金") {
    return null;
  }
  if (order.stage === "disbursed" && order.disbursement_commercial_amount) {
    return order.disbursement_commercial_amount;
  }
  return order.commercial_loan_amount;
}

export function policyFormFromLedger(ledger: MerchantLedger): PolicyValues {
  return {
    points_rate: moneyInput(ledger.points_rate),
    stage_enabled: Boolean(ledger.stage_enabled),
    stage_amount: moneyInput(ledger.stage_amount),
    special_enabled: Boolean(ledger.special_enabled),
    special_amount: moneyInput(ledger.special_amount),
    adjust_direction:
      ledger.adjust_direction === "decrease" ? "decrease" : "increase",
    adjust_amount: moneyInput(ledger.adjust_amount),
  };
}

export function policyCalcRows(order: OrderDetail, values: PolicyValues): CalcRow[] {
  const baseAmount = toNumber(ledgerBaseAmount(order));
  const rate = toNumber(values.points_rate);
  const base = round2((baseAmount * rate) / 1000);
  const stage = values.stage_enabled ? toNumber(values.stage_amount) : 0;
  const special = values.special_enabled ? toNumber(values.special_amount) : 0;
  const adjustAmount = toNumber(values.adjust_amount);
  const adjust =
    values.adjust_direction === "increase"
      ? adjustAmount
      : values.adjust_direction === "decrease"
        ? -adjustAmount
        : 0;
  const payable = round2(base + stage + special + adjust);
  const baseNote =
    baseAmount > 0
      ? `${formatWan(baseAmount)} 万 × ${formatRate(values.points_rate || "0")}‰`
      : `商贷 — × ${formatRate(values.points_rate || "0")}‰`;
  return [
    { key: "rate", label: "商户点数", note: "按商贷算", value: `${formatRate(values.points_rate || "0")}‰` },
    {
      key: "base",
      label: "基础点数",
      note: baseNote,
      value: baseAmount > 0 ? `${formatYuan(base)} 元` : "—",
    },
    {
      key: "stage",
      label: "阶段政策",
      note: values.stage_enabled ? "享受" : "不享受",
      value: values.stage_enabled ? signedYuan(stage) : "0 元",
    },
    {
      key: "special",
      label: "特别政策",
      note: values.special_enabled ? "享受" : "不享受",
      value: values.special_enabled ? signedYuan(special) : "0 元",
    },
    {
      key: "adjust",
      label: "手动调整",
      note:
        values.adjust_direction === "increase"
          ? "增加"
          : values.adjust_direction === "decrease"
            ? "减少"
            : "不调整",
      value: signedYuan(adjust),
    },
    { key: "total", label: "应付合计", note: "", value: `${formatYuan(payable)} 元`, total: true },
  ];
}

export function paymentRowsOf(ledger: MerchantLedger): PaymentRow[] {
  const payable = toNumber(ledger.payable);
  let remaining = payable;
  const rows: PaymentRow[] = [];
  for (const payment of ledger.payments || []) {
    remaining = round2(remaining - toNumber(payment.amount));
    rows.push({
      id: payment.id,
      text: `${payment.pay_date} · 应付 ${formatYuan(payable)} 元 · 支付 ${formatYuan(payment.amount)} 元 · 未付 ${formatYuan(remaining)} 元`,
    });
  }
  return rows;
}

/** 账本接口返回后一次性写入页面的展示字段。 */
export function buildLedgerPatch(
  ledger: MerchantLedger,
  order: OrderDetail,
  policyEditing: boolean,
): WechatMiniprogram.IAnyObject {
  const logs: OpLogRow[] = (ledger.logs || []).map((log) => ({
    id: log.id,
    time: formatShortDateTime(log.created_at),
    title: `${log.actor_name || ""} ${log.action}`.trim(),
    detail: log.detail || "",
  }));
  return {
    ledger,
    ledgerLoading: false,
    ledgerError: "",
    ...(policyEditing ? {} : { policyForm: policyFormFromLedger(ledger) }),
    policySummary: `点数 ${formatRate(ledger.points_rate)}‰ · 应付 ${formatYuan(ledger.payable)} 元 · 未付 ${formatYuan(ledger.unpaid)} 元`,
    policyCalc: policyCalcRows(order, policyFormFromLedger(ledger)),
    paymentSummary: `${ledger.payment_status} · 已付 ${formatYuan(ledger.paid)} 元 · 未付 ${formatYuan(ledger.unpaid)} 元`,
    paymentRows: paymentRowsOf(ledger),
    paymentDisabled: toNumber(ledger.unpaid) <= 0,
    paymentStatusText: ledger.payment_status,
    paymentPayableText: formatYuan(ledger.payable),
    paymentPaidUnpaidText: `${formatYuan(ledger.paid)} 元 / ${formatYuan(ledger.unpaid)} 元`,
    logs,
  };
}
