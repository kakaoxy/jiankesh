import { AGENCIES } from "./options.ts";
import { MISSING_CLIENT_NAME, todayISO } from "./presentation.ts";
import type {
  LoanCount,
  LoanMethod,
  Marriage,
  Order,
  SalesPolicyDetail,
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
    | "propertyAddress"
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
  propertyAddress: string;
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
  /** 031：本次提交将锁定的政策明细，供侧栏与确认弹窗展示；ready 时必有。 */
  detail?: SalesPolicyDetail;
};

export const SERVER_FIELDS: Record<string, FieldErrorKey> = {
  sign_date: "date",
  sign_address: "address",
  property_address: "propertyAddress",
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
  basic: ["signDate", "storeId", "agentId", "salesId", "address", "propertyAddress", "orderNo"],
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
  basic: ["date", "address", "propertyAddress", "orderNo", "store", "agent", "sales"],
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
  propertyAddress: "basic",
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
  propertyAddress: "sign-property-address",
  orderNo: "sign-order-no",
  store: "sign-store",
  agent: "sign-agent",
  sales: "sign-sales",
  contractAmount: "sign-contract",
  loanMethod: "sign-loan-method",
  loanCount: "sign-loan-count",
  loanAmount: "sign-amount",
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

/** 监管方式为纯监管/带押过户时必须选择监管机构。 */
export function needsAgencyFor(supervision: Supervision | ""): boolean {
  return supervision === "纯监管" || supervision === "带押过户";
}

/**
 * 首个存在“必填项为空”的区块。进入签单页时据此自动展开编辑，避免用户在只读态看到
 * 一堆“—”却不知道先补哪一块；一次仍只展开一个区块（按 BLOCK_ORDER 顺序）。
 */
function blockMissing(
  block: EditBlock,
  form: SignFormState,
  ctx: { branchId: number | null; officerId: number | null },
): boolean {
  if (block === "basic") {
    // 028：对接经纪人选填，缺失由销售在业务确认补充，不触发签单基础自动展开。
    // 029：物业地址签单确认必填，历史/存量订单缺失时同样自动展开补填。
    return (
      !form.signDate ||
      !form.address.trim() ||
      !form.propertyAddress.trim() ||
      !form.storeId ||
      !form.salesId
    );
  }
  if (block === "loan") {
    const combo = form.loanMethod === "组合贷";
    const loanIncomplete = combo
      ? !form.commercialAmount.trim() || !form.fundAmount.trim()
      : !form.loanAmount.trim();
    return !form.contractAmount.trim() || !form.loanMethod || !form.loanCount || loanIncomplete;
  }
  if (block === "customer") return !form.clientName.trim();
  if (block === "institution") {
    const agencyRequired = needsAgencyFor(form.supervision);
    return (
      !ctx.branchId ||
      !ctx.officerId ||
      !form.supervision ||
      (agencyRequired && !form.agency) ||
      (agencyRequired && form.agency === "其他机构" && !form.otherAgency.trim())
    );
  }
  return form.costIncurred && !form.costAmount.trim();
}

/**
 * 首个存在“必填项为空”的区块。进入签单页时据此自动展开编辑，避免用户在只读态看到
 * 一堆“—”却不知道先补哪一块；一次仍只展开一个区块（按 BLOCK_ORDER 顺序）。
 * 传 `after` 时只找该区块之后的缺填区块，用于完成一块后连续补填、避免往回跳。
 */
export function firstIncompleteBlock(
  form: SignFormState,
  ctx: { branchId: number | null; officerId: number | null },
  options?: { after?: EditBlock },
): EditBlock | null {
  const start = options?.after ? BLOCK_ORDER.indexOf(options.after) + 1 : 0;
  return BLOCK_ORDER.slice(start).find((block) => blockMissing(block, form, ctx)) ?? null;
}

export function initialForm(order: Order): SignFormState {
  const savedAgency = order.agency ?? "";
  const known = (AGENCIES as readonly string[]).includes(savedAgency);
  return {
    // 默认带报单预约日期（决定编号年月与政策版本日期）；未填预约日期时退回业务日当天。
    signDate: order.signDate || order.appointmentDate || todayISO(),
    address: order.address ?? "",
    propertyAddress: order.propertyAddress ?? "",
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
