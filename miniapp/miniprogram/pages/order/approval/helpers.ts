/** 登记批复页：通过/未通过双分支、日期边界与 422 定位（032 §5.15）。 */
import type { components } from "../../../../types/api";
import {
  formatRate,
  formatWan,
  todayISO,
  wanToYuan,
  weekdayLabel,
  yuanToWanInput,
} from "../../../utils/format";

export type Order = components["schemas"]["OrderResponse"];
export type ApprovalPayload = components["schemas"]["OrderApproval"];
export type DisbursementCondition = "收件收据放款" | "新产证放款";

export const DISBURSEMENT_CONDITIONS: DisbursementCondition[] = ["收件收据放款", "新产证放款"];

export interface ApprovalForm {
  passed: boolean;
  date: string;
  bankId: number;
  bankName: string;
  bankShort: string;
  commercialWan: string;
  fundWan: string;
  condition: DisbursementCondition | "";
  note: string;
}

export interface ApprovalDefaults {
  commercialWan: string;
  fundWan: string;
}

export const APPROVAL_FIELD_IDS: Record<string, string> = {
  approval_date: "f-approval-date",
  approval_bank_branch_id: "f-approval-bank",
  approval_commercial_amount: "f-approval-commercial",
  approval_fund_amount: "f-approval-fund",
  approval_amount: "f-approval-total",
  disbursement_condition: "f-approval-condition",
  approval_note: "f-approval-note",
};

const FORM_ERROR_KEYS: Partial<Record<keyof ApprovalForm, string>> = {
  date: "approval_date",
  bankId: "approval_bank_branch_id",
  commercialWan: "approval_commercial_amount",
  fundWan: "approval_fund_amount",
  condition: "disbursement_condition",
  note: "approval_note",
};

export function formErrorKey(field: keyof ApprovalForm): string {
  return FORM_ERROR_KEYS[field] ?? "";
}

export function approvalDefaults(order: Order): ApprovalDefaults {
  const method = order.loan_method ?? "商贷";
  if (method === "组合贷") {
    return {
      commercialWan: yuanToWanInput(order.commercial_loan_amount),
      fundWan: yuanToWanInput(order.fund_loan_amount),
    };
  }
  if (method === "商贷") {
    return {
      commercialWan: yuanToWanInput(order.commercial_loan_amount || order.loan_amount),
      fundWan: "0",
    };
  }
  return {
    commercialWan: "0",
    fundWan: yuanToWanInput(order.fund_loan_amount || order.loan_amount),
  };
}

export function initialApprovalForm(order: Order, defaults: ApprovalDefaults): ApprovalForm {
  const passed = order.approval_result !== "rejected";
  return {
    passed,
    date: todayISO(),
    bankId: order.approval_bank_branch_id ?? order.bank_branch_id ?? 0,
    bankName: order.approval_bank_name ?? order.bank_full_name ?? order.bank_branch_name ?? "",
    bankShort: order.approval_bank_short ?? order.bank_short_name ?? "",
    commercialWan: passed ? defaults.commercialWan : "0",
    fundWan: passed ? defaults.fundWan : "0",
    condition: order.disbursement_condition ?? DISBURSEMENT_CONDITIONS[0],
    note: order.approval_note ?? "",
  };
}

export function approvalTotalWan(form: ApprovalForm, method: string | null | undefined): string {
  if (method === "组合贷") {
    const total = (Number(form.commercialWan) || 0) + (Number(form.fundWan) || 0);
    return total > 0 ? String(Math.round(total * 10000) / 10000) : "";
  }
  if (method === "公积金") {
    return form.fundWan.trim();
  }
  return form.commercialWan.trim();
}

export function approvalTotalText(form: ApprovalForm, method: string | null | undefined): string {
  const total = approvalTotalWan(form, method);
  return total && Number(total) > 0 ? `${formatRate(total)} 万` : "0 万";
}

function wanText(value: string | null): string {
  const text = formatWan(value);
  return text === "—" ? text : `${text} 万`;
}

export function appliedTotalText(order: Order): string {
  return wanText(order.loan_amount);
}

export function appliedCommercialText(order: Order): string {
  return wanText(order.commercial_loan_amount);
}

export function appliedFundText(order: Order): string {
  return wanText(order.fund_loan_amount);
}

export function validateApprovalForm(
  form: ApprovalForm,
  order: Order,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.date) {
    errors.approval_date = "请选择批复日期";
  } else if (form.date > todayISO()) {
    errors.approval_date = "批复日期不能晚于今天";
  } else if (order.sign_date && form.date < order.sign_date) {
    errors.approval_date = "批复日期不能早于签单日期";
  }
  const method = order.loan_method ?? "商贷";
  if (form.commercialWan.trim() && !wanToYuan(form.commercialWan) && method !== "公积金") {
    errors.approval_commercial_amount = "金额格式不正确（最多 4 位小数）";
  }
  if (form.fundWan.trim() && !wanToYuan(form.fundWan) && method !== "商贷") {
    errors.approval_fund_amount = "金额格式不正确（最多 4 位小数）";
  }
  if (form.passed) {
    if (!form.bankId) {
      errors.approval_bank_branch_id = "请选择批复银行";
    }
    if (method === "组合贷") {
      if ((Number(form.commercialWan) || 0) <= 0) {
        errors.approval_commercial_amount = "商贷审批金额必须大于 0";
      }
      if ((Number(form.fundWan) || 0) <= 0) {
        errors.approval_fund_amount = "公积金审批金额必须大于 0";
      }
    } else if (method === "商贷") {
      if ((Number(form.commercialWan) || 0) <= 0) {
        errors.approval_commercial_amount = "商贷审批金额必须大于 0";
      }
    } else if ((Number(form.fundWan) || 0) <= 0) {
      errors.approval_fund_amount = "公积金审批金额必须大于 0";
    }
    if (!form.condition) {
      errors.disbursement_condition = "请选择放款条件";
    }
    const contract = order.contract_amount ? Number(order.contract_amount) / 10000 : 0;
    const total = Number(approvalTotalWan(form, method)) || 0;
    if (contract > 0 && total > contract) {
      errors.approval_amount = "审批金额不能大于合同价";
    }
  }
  if (form.note.length > 200) {
    errors.approval_note = "备注不超过 200 字";
  }
  return errors;
}

export function buildApprovalPayload(form: ApprovalForm, order: Order): ApprovalPayload {
  const method = order.loan_method ?? "商贷";
  const totalWan = approvalTotalWan(form, method);
  const totalYuan = wanToYuan(totalWan) || "0";
  const isCombo = method === "组合贷";
  return {
    approval_date: form.date,
    approval_result: form.passed ? "approved" : "rejected",
    approval_bank_branch_id: form.bankId || null,
    approval_bank_name: form.bankName || null,
    approval_bank_short: form.bankShort || null,
    approval_amount: form.passed ? totalYuan : "0",
    approval_commercial_amount: form.passed && isCombo ? wanToYuan(form.commercialWan) : null,
    approval_fund_amount: form.passed && isCombo ? wanToYuan(form.fundWan) : null,
    disbursement_condition: form.passed ? form.condition || null : null,
    approval_note: form.note.trim() || null,
  };
}

export function approvalDateWeekday(value: string): string {
  return weekdayLabel(value);
}
