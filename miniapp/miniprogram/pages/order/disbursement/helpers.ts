/** 登记放款页：金额默认审批值可改、核对勾选与仅 >0 校验（032 §5.16 / D11 / D23）。 */
import type { components } from "../../../../types/api";
import {
  formatWan,
  todayISO,
  wanToYuan,
  weekdayLabel,
  yuanToWanInput,
} from "../../../utils/format";

export type Order = components["schemas"]["OrderResponse"];
export type DisbursementPayload = components["schemas"]["OrderDisbursement"];

export interface DisbursementForm {
  date: string;
  commercialWan: string;
  fundWan: string;
  note: string;
  checked: boolean;
}

export const DISBURSEMENT_FIELD_IDS: Record<string, string> = {
  disbursement_date: "f-disb-date",
  disbursement_commercial_amount: "f-disb-commercial",
  disbursement_fund_amount: "f-disb-fund",
  amount_consistent: "f-disb-check",
  disbursement_note: "f-disb-note",
};

export function initialDisbursementForm(order: Order): DisbursementForm {
  const method = order.loan_method ?? "商贷";
  const commercial = firstText(
    order.disbursement_commercial_amount,
    order.approval_commercial_amount,
    method === "商贷" ? order.approval_amount : null,
    order.commercial_loan_amount,
    method === "商贷" ? order.loan_amount : null,
  );
  const fund = firstText(
    order.disbursement_fund_amount,
    order.approval_fund_amount,
    method === "公积金" ? order.approval_amount : null,
    order.fund_loan_amount,
    method === "公积金" ? order.loan_amount : null,
  );
  return {
    date: todayISO(),
    commercialWan: method === "公积金" ? "0" : yuanToWanInput(commercial),
    fundWan: method === "商贷" ? "0" : yuanToWanInput(fund),
    note: order.disbursement_note ?? "",
    checked: false,
  };
}

function firstText(...values: Array<string | null | undefined>): string {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== "") {
      return value;
    }
  }
  return "";
}

export function disbursementTotalWan(
  form: DisbursementForm,
  method: string | null | undefined,
): string {
  if (method === "组合贷") {
    const total = (Number(form.commercialWan) || 0) + (Number(form.fundWan) || 0);
    return total > 0 ? String(Math.round(total * 10000) / 10000) : "";
  }
  if (method === "公积金") {
    return form.fundWan.trim();
  }
  return form.commercialWan.trim();
}

export function disbursementTotalText(
  form: DisbursementForm,
  method: string | null | undefined,
): string {
  const total = disbursementTotalWan(form, method);
  return total && Number(total) > 0 ? `${formatWan(wanToYuan(total))} 万` : "0 万";
}

export function approvalTotalText(order: Order): string {
  const value = order.approval_amount;
  return value ? `${formatWan(value)} 万` : "—";
}

export function approvalCommercialText(order: Order): string {
  const method = order.loan_method ?? "商贷";
  const value =
    order.approval_commercial_amount ||
    (method === "商贷" ? order.approval_amount : null) ||
    order.commercial_loan_amount;
  return value ? `${formatWan(value)} 万` : "—";
}

export function approvalFundText(order: Order): string {
  const method = order.loan_method ?? "商贷";
  const value =
    order.approval_fund_amount ||
    (method === "公积金" ? order.approval_amount : null) ||
    order.fund_loan_amount;
  return value ? `${formatWan(value)} 万` : "—";
}

export function mismatchText(order: Order, form: DisbursementForm): string {
  const method = order.loan_method ?? "商贷";
  const approvalWan = order.approval_amount ? Number(order.approval_amount) / 10000 : 0;
  const actualWan = Number(disbursementTotalWan(form, method)) || 0;
  if (approvalWan <= 0 || actualWan <= 0) {
    return "";
  }
  const diff = Math.round((actualWan - approvalWan) * 10000) / 10000;
  if (Math.abs(diff) < 0.0001) {
    return "";
  }
  return `和批的差 ${formatWan(wanToYuan(String(diff)))} 万`;
}

export function validateDisbursementForm(
  form: DisbursementForm,
  order: Order,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.date) {
    errors.disbursement_date = "请选择放款日期";
  } else if (form.date > todayISO()) {
    errors.disbursement_date = "放款日期不能晚于今天";
  } else if (order.approval_date && form.date < order.approval_date) {
    errors.disbursement_date = "放款日期不能早于审批通过日期";
  }
  const method = order.loan_method ?? "商贷";
  if (form.commercialWan.trim() && !wanToYuan(form.commercialWan) && method !== "公积金") {
    errors.disbursement_commercial_amount = "金额格式不正确（最多 6 位小数）";
  }
  if (form.fundWan.trim() && !wanToYuan(form.fundWan) && method !== "商贷") {
    errors.disbursement_fund_amount = "金额格式不正确（最多 6 位小数）";
  }
  if (method === "组合贷") {
    if ((Number(form.commercialWan) || 0) <= 0) {
      errors.disbursement_commercial_amount = "商贷放款金额必须大于 0";
    }
    if ((Number(form.fundWan) || 0) <= 0) {
      errors.disbursement_fund_amount = "公积金放款金额必须大于 0";
    }
  } else if (method === "商贷") {
    if ((Number(form.commercialWan) || 0) <= 0) {
      errors.disbursement_commercial_amount = "放款金额必须大于 0";
    }
  } else if ((Number(form.fundWan) || 0) <= 0) {
    errors.disbursement_fund_amount = "放款金额必须大于 0";
  }
  if (!form.checked) {
    errors.amount_consistent = "请勾选“钱要对上才能交”后再提交";
  }
  if (form.note.length > 200) {
    errors.disbursement_note = "备注不超过 200 字";
  }
  return errors;
}

export function buildDisbursementPayload(
  form: DisbursementForm,
  order: Order,
): DisbursementPayload {
  const method = order.loan_method ?? "商贷";
  const total = disbursementTotalWan(form, method);
  return {
    disbursement_date: form.date,
    disbursement_amount: wanToYuan(total) || "0",
    disbursement_commercial_amount: method === "组合贷" ? wanToYuan(form.commercialWan) : null,
    disbursement_fund_amount: method === "组合贷" ? wanToYuan(form.fundWan) : null,
    amount_consistent: true,
    disbursement_note: form.note.trim() || null,
  };
}

export function disbursementDateWeekday(value: string): string {
  return weekdayLabel(value);
}
