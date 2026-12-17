import { todayISO } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";

export type FieldErrors = Partial<
  Record<"date" | "amount" | "commercialAmount" | "fundAmount" | "checklist" | "note", string>
>;

/** 026 §10 Q4：收件收据/新产证/产调/抵押证移入「过户资料维护」，客户信息面板只留其他材料。 */
export const OTHER_DISBURSED_SLOTS = [{ stage: "disbursed" as const, category: "other" }];

export type FormState = {
  date: string;
  amount: string;
  commercialAmount: string;
  fundAmount: string;
  note: string;
  checklist: [boolean, boolean, boolean];
};

export const SERVER_FIELDS: Record<string, keyof FieldErrors> = {
  disbursement_date: "date",
  disbursement_amount: "amount",
  disbursement_commercial_amount: "commercialAmount",
  disbursement_fund_amount: "fundAmount",
  disbursement_note: "note",
  amount_consistent: "checklist",
};

/** 首错定位：与表单自上而下的顺序一致（复用签单屏 FIELD_FOCUS 模式）。 */
export const FIELD_FOCUS: Record<keyof FieldErrors, string> = {
  date: "disbursement-date",
  commercialAmount: "disbursement-commercial",
  fundAmount: "disbursement-fund",
  amount: "disbursement-amount",
  checklist: "disbursement-checklist",
  note: "disbursement-note",
};

export function initialForm(order: Order): FormState {
  const approved = order.approvedAmount ?? order.approval?.amount ?? 0;
  return {
    date: order.disbursement?.date ?? todayISO(),
    amount: String(order.disbursement?.amount ?? approved),
    commercialAmount: order.disbursementCommercialAmount
      ? String(order.disbursementCommercialAmount)
      : order.approvalCommercialAmount
        ? String(order.approvalCommercialAmount)
        : order.commercialAmount
          ? String(order.commercialAmount)
          : "",
    fundAmount: order.disbursementFundAmount
      ? String(order.disbursementFundAmount)
      : order.approvalFundAmount
        ? String(order.approvalFundAmount)
        : order.fundAmount
          ? String(order.fundAmount)
          : "",
    note: order.disbursement?.note ?? "",
    checklist: order.disbursement?.checklist ?? [false, false, false],
  };
}
