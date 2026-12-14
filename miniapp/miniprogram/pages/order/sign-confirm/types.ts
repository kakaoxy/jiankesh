/** 签单确认页共享类型与常量（032 §5.14）。 */
import type { components } from "../../../../types/api";

export type Order = components["schemas"]["OrderResponse"];
export type SignConfirmPayload = components["schemas"]["OrderSignConfirm"];
export type PolicyResolveResponse = components["schemas"]["PolicyResolveResponse"];
export type PolicySummary = components["schemas"]["PolicySummary"];
export type PolicyRateTier = components["schemas"]["PolicyRateTier"];

export const LOAN_METHODS = ["组合贷", "商贷", "公积金"] as const;
export type LoanMethod = (typeof LOAN_METHODS)[number];
export type LoanCount = "首套" | "二套";
export type PolicySide = "pub" | "pri";

export const SUPERVISION_OPTIONS = ["不监管", "纯监管", "带押过户"] as const;
export const AGENCY_OPTIONS = ["置业担保", "同策", "其他"] as const;
export const MARRIAGE_OPTIONS = ["未婚", "已婚", "离异"] as const;
export const WORK_OPTIONS = ["上班族", "企业主", "灵活就业", "其他"] as const;

export interface SignForm {
  signDate: string;
  signAddress: string;
  propertyAddress: string;
  orderNo: string;
  storeId: number;
  storeName: string;
  agentId: number;
  agentName: string;
  bankBranchId: number;
  bankName: string;
  officerId: number;
  officerName: string;
  officerPhone: string;
  supervision: string;
  agency: string;
  agencyName: string;
  contractWan: string;
  loanMethod: LoanMethod;
  loanCount: LoanCount;
  commercialWan: string;
  fundWan: string;
  customerName: string;
  customerPhone: string;
  customerIdCard: string;
  customerIdCardLocked: boolean;
  marriage: string;
  workType: string;
  specialNote: string;
  costIncurred: boolean;
  costAmount: string;
  costNote: string;
  side: PolicySide;
  pubSubsidy: boolean;
  stageApplied: boolean;
  specialApplied: boolean;
}

export interface PolicyState {
  status: "idle" | "loading" | "ready" | "error";
  data: PolicyResolveResponse | null;
  message: string;
}

export interface PolicyView {
  status: string;
  hint: string;
  error: string;
  canSubmit: boolean;
  versionNo: number;
  pubAvailable: boolean;
  priAvailable: boolean;
  pubSideText: string;
  priSideText: string;
  subsidyAvailable: boolean;
  stageAvailable: boolean;
  specialAvailable: boolean;
  subsidyChipText: string;
  stageChipText: string;
  specialChipText: string;
  sideMissingText: string;
  totalText: string;
}

export interface PolicyChoice {
  side: PolicySide;
  rate: number;
  pubSubsidyRate: number | null;
  stageMode: "amount" | "ratio" | null;
  stageValue: number | null;
  specialMode: "amount" | "ratio" | null;
  specialValue: number | null;
}

export const SIGN_FIELD_IDS: Record<string, string> = {
  order_no: "f-sign-order-no",
  sign_date: "f-sign-date",
  sign_address: "f-sign-address",
  store_id: "f-sign-store",
  agent_id: "f-sign-agent",
  bank_branch_id: "f-sign-bank",
  officer_id: "f-sign-officer",
  supervision: "f-sign-supervision",
  supervision_agency: "f-sign-agency",
  supervision_agency_name: "f-sign-agency-name",
  contract_amount: "f-sign-contract",
  loan_method: "f-sign-loan-method",
  loan_count: "f-sign-loan-count",
  commercial_loan_amount: "f-sign-commercial",
  fund_loan_amount: "f-sign-fund",
  loan_amount: "f-sign-total",
  customer_name: "f-sign-customer-name",
  customer_phone: "f-sign-customer-phone",
  customer_id_card: "f-sign-customer-id",
  special_note: "f-sign-special-note",
  property_address: "f-sign-property",
  cost_amount: "f-sign-cost",
  cost_note: "f-sign-cost-note",
  sales_policy_side: "f-sign-policy",
};

const FORM_ERROR_KEYS: Partial<Record<keyof SignForm, string>> = {
  signDate: "sign_date",
  signAddress: "sign_address",
  propertyAddress: "property_address",
  orderNo: "order_no",
  storeId: "store_id",
  agentId: "agent_id",
  bankBranchId: "bank_branch_id",
  officerId: "officer_id",
  supervision: "supervision",
  agency: "supervision_agency",
  agencyName: "supervision_agency_name",
  contractWan: "contract_amount",
  loanMethod: "loan_method",
  loanCount: "loan_count",
  commercialWan: "commercial_loan_amount",
  fundWan: "fund_loan_amount",
  customerName: "customer_name",
  customerPhone: "customer_phone",
  customerIdCard: "customer_id_card",
  specialNote: "special_note",
  costAmount: "cost_amount",
  costNote: "cost_note",
};

export function formErrorKey(field: keyof SignForm): string {
  return FORM_ERROR_KEYS[field] ?? "";
}
