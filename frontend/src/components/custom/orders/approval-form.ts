import { bankName } from "@/lib/orders/presentation";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import type { ApprovalCondition, Order } from "@/lib/orders/types";

export type FieldErrors = Partial<
  Record<"date" | "bank" | "amount" | "commercialAmount" | "fundAmount" | "condition", string>
>;

/** 校验失败字段 → 控件 id；对象键顺序即首错定位顺序（与 validate 检查顺序一致）。 */
export const FIELD_FOCUS: Record<keyof FieldErrors, string> = {
  date: "approval-date",
  bank: "approval-bank",
  commercialAmount: "approval-commercial",
  fundAmount: "approval-fund",
  amount: "approval-amount",
  condition: "approval-condition",
};

export const APPROVAL_SLOTS = ATTACHMENT_CATEGORIES.approval.map((category) => ({
  stage: "approval" as const,
  category,
}));

export type FormState = {
  passed: boolean;
  date: string;
  bank: string;
  amount: string;
  commercialAmount: string;
  fundAmount: string;
  condition: ApprovalCondition;
  note: string;
};

/** 后端 422 的字段名 → 表单字段。未映射的错误统一在顶部展示 message。 */
export const SERVER_FIELDS: Record<string, keyof FieldErrors> = {
  approval_date: "date",
  approval_amount: "amount",
  approval_commercial_amount: "commercialAmount",
  approval_fund_amount: "fundAmount",
  approval_bank_name: "bank",
  approval_bank_branch_id: "bank",
  disbursement_condition: "condition",
};

export function initialForm(order: Order): FormState {
  return {
    passed: order.approvalResult !== "rejected",
    date: order.approval?.date ?? "",
    bank:
      order.approval?.bank ||
      order.bankFull ||
      `${bankName(order.bankShort)}${order.branch ?? ""}`,
    amount: String(order.approvedAmount ?? order.approval?.amount ?? order.amount),
    commercialAmount: order.approvalCommercialAmount
      ? String(order.approvalCommercialAmount)
      : order.commercialAmount
        ? String(order.commercialAmount)
        : "",
    fundAmount: order.approvalFundAmount
      ? String(order.approvalFundAmount)
      : order.fundAmount
        ? String(order.fundAmount)
        : "",
    condition: order.approval?.condition ?? "收件收据放款",
    note: order.approval?.note ?? "",
  };
}
