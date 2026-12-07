import { AGENCIES } from "./options.ts";
import { MISSING_CLIENT_NAME } from "./presentation.ts";
import type {
  LoanCount,
  LoanMethod,
  Marriage,
  Order,
  SalesPolicySide,
  Supervision,
  WorkType,
} from "./types.ts";

export type EditBlock = "basic" | "loan" | "customer" | "institution" | "policy";

export const BLOCK_ORDER: EditBlock[] = ["basic", "loan", "customer", "institution", "policy"];

export const BLOCK_TITLES: Record<EditBlock, string> = {
  basic: "签单基础",
  loan: "按揭需求",
  customer: "客户信息",
  institution: "签单机构",
  policy: "政策与成本",
};

export const BLOCK_INDEX: Record<EditBlock, number> = {
  basic: 1,
  loan: 2,
  customer: 3,
  institution: 4,
  policy: 5,
};

export type FieldErrors = Partial<
  Record<
    | "date"
    | "address"
    | "orderNo"
    | "cost"
    | "agency"
    | "supervision"
    | "clientName"
    | "clientPhone"
    | "clientIdCard"
    | "contractAmount"
    | "loanMethod"
    | "loanCount"
    | "loanAmount"
    | "commercialAmount"
    | "fundAmount"
    | "policy"
    | "bank"
    | "officer"
    | "store"
    | "agent"
    | "sales",
    string
  >
>;

export type FieldErrorKey = keyof FieldErrors;

export type SignFormState = {
  signDate: string;
  address: string;
  orderNo: string;
  supervision: Supervision | "";
  agency: string;
  otherAgency: string;
  costIncurred: boolean;
  costAmount: string;
  costNote: string;
  clientName: string;
  clientPhone: string;
  clientIdCard: string;
  marriage: Marriage | "";
  work: WorkType | "";
  specialNote: string;
  contractAmount: string;
  loanMethod: LoanMethod | "";
  loanCount: LoanCount | "";
  loanAmount: string;
  commercialAmount: string;
  fundAmount: string;
  multiChild: boolean;
  storeId: number;
  agentId: number;
  salesId: number;
};

export type SignPolicyForm = {
  side: SalesPolicySide;
  pubSubsidy: boolean;
  stageApplied: boolean;
  specialApplied: boolean;
};

/** 政策面板向签单屏回报的解析状态；amount/label 供侧栏实时返点与政策文案使用。 */
export type SignPolicyStatus = {
  ready: boolean;
  hint: string;
  amount?: number;
  label?: string;
  versionNo?: number;
};

export const SERVER_FIELDS: Record<string, FieldErrorKey> = {
  sign_date: "date",
  sign_address: "address",
  order_no: "orderNo",
  cost_amount: "cost",
  cost_note: "cost",
  has_cost: "cost",
  supervision: "supervision",
  supervision_agency: "agency",
  supervision_agency_name: "agency",
  customer_name: "clientName",
  customer_phone: "clientPhone",
  customer_id_card: "clientIdCard",
  contract_amount: "contractAmount",
  loan_method: "loanMethod",
  loan_count: "loanCount",
  loan_amount: "loanAmount",
  commercial_loan_amount: "commercialAmount",
  fund_loan_amount: "fundAmount",
  store_id: "store",
  agent_id: "agent",
  sales_id: "sales",
  bank_branch_id: "bank",
  officer_id: "officer",
  sales_policy_side: "policy",
  sales_pub_subsidy: "policy",
  sales_stage_applied: "policy",
  sales_special_applied: "policy",
};

/** 每个区块可回滚/可编辑的表单字段。 */
export const BLOCK_FIELDS: Record<EditBlock, (keyof SignFormState)[]> = {
  basic: ["signDate", "storeId", "agentId", "salesId", "address", "orderNo"],
  loan: [
    "contractAmount",
    "loanMethod",
    "loanCount",
    "loanAmount",
    "commercialAmount",
    "fundAmount",
    "multiChild",
  ],
  customer: ["clientName", "clientPhone", "clientIdCard", "marriage", "work", "specialNote"],
  institution: ["supervision", "agency", "otherAgency"],
  policy: ["costIncurred", "costAmount", "costNote"],
};

/** 每个区块需要校验的错误键。 */
export const BLOCK_ERROR_KEYS: Record<EditBlock, FieldErrorKey[]> = {
  basic: ["date", "address", "orderNo", "store", "agent", "sales"],
  loan: [
    "contractAmount",
    "loanMethod",
    "loanCount",
    "loanAmount",
    "commercialAmount",
    "fundAmount",
  ],
  customer: ["clientName", "clientPhone", "clientIdCard"],
  institution: ["bank", "officer", "supervision", "agency"],
  policy: ["policy", "cost"],
};

export const FIELD_BLOCK: Record<FieldErrorKey, EditBlock> = {
  date: "basic",
  address: "basic",
  orderNo: "basic",
  store: "basic",
  agent: "basic",
  sales: "basic",
  contractAmount: "loan",
  loanMethod: "loan",
  loanCount: "loan",
  loanAmount: "loan",
  commercialAmount: "loan",
  fundAmount: "loan",
  clientName: "customer",
  clientPhone: "customer",
  clientIdCard: "customer",
  bank: "institution",
  officer: "institution",
  supervision: "institution",
  agency: "institution",
  policy: "policy",
  cost: "policy",
};

export const FIELD_FOCUS: Record<FieldErrorKey, string> = {
  date: "sign-date",
  address: "sign-address",
  orderNo: "sign-order-no",
  store: "sign-store",
  agent: "sign-agent",
  sales: "sign-sales",
  contractAmount: "sign-contract",
  loanMethod: "sign-loan-method",
  loanCount: "sign-loan-count",
  loanAmount: "sign-loan-amount",
  commercialAmount: "sign-commercial",
  fundAmount: "sign-fund",
  clientName: "sign-client",
  clientPhone: "sign-client-phone",
  clientIdCard: "sign-client-idcard",
  bank: "sign-bank",
  officer: "sign-officer",
  supervision: "sign-supervision",
  agency: "sign-agency",
  policy: "sign-policy",
  cost: "sign-cost",
};

export function initialForm(order: Order): SignFormState {
  const savedAgency = order.agency ?? "";
  const known = (AGENCIES as readonly string[]).includes(savedAgency);
  return {
    signDate: order.signDate ?? "",
    address: order.address ?? "",
    orderNo: order.orderNo ?? "",
    // 签单即成立，历史“暂不确定”视为未选，必须重新选择。
    supervision: order.supervision === "暂不确定" ? "" : (order.supervision ?? ""),
    agency: known || !savedAgency ? savedAgency : "其他机构",
    otherAgency: known ? "" : savedAgency,
    costIncurred: order.costIncurred ?? false,
    costAmount: order.costAmount ? String(order.costAmount) : "",
    costNote: order.costNote ?? "",
    clientName: order.clientName === MISSING_CLIENT_NAME ? "" : order.clientName,
    clientPhone: order.clientPhone,
    clientIdCard: order.clientIdCard,
    marriage: order.clientMarriage ?? "",
    work: order.clientWork ?? "",
    specialNote: order.specialNote ?? "",
    contractAmount: order.contractAmount ? String(order.contractAmount) : "",
    loanMethod: order.loanMethod ?? "",
    loanCount: order.loanCount ?? "",
    loanAmount: order.amount ? String(order.amount) : "",
    commercialAmount: order.commercialAmount ? String(order.commercialAmount) : "",
    fundAmount: order.fundAmount ? String(order.fundAmount) : "",
    multiChild: order.multiChild ?? false,
    storeId: order.storeId ?? 0,
    agentId: order.agentId ?? 0,
    salesId: order.salesId ?? 0,
  };
}
