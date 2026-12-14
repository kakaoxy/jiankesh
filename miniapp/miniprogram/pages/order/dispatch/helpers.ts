import type { components } from "../../../../types/api";
import {
  addYuan,
  formatDate,
  formatWan,
  wanToYuan,
} from "../../../utils/format";
import type { Order } from "../../../utils/order";

export type Attachment = components["schemas"]["AttachmentResponse"];
export type LoanMethod = "组合贷" | "商贷" | "公积金";
export type Supervision = "暂不确定" | "不监管" | "纯监管" | "带押过户";
export type SupervisionAgency = "置业担保" | "同策" | "其他";

export interface MaterialDefinition {
  category: "id_card" | "property" | "property_survey" | "credit" | "social_security" | "other";
  label: string;
}

export const MATERIAL_DEFINITIONS: MaterialDefinition[] = [
  { category: "id_card", label: "身份证" },
  { category: "property", label: "产证" },
  { category: "property_survey", label: "产调" },
  { category: "credit", label: "征信" },
  { category: "social_security", label: "交金信息" },
  { category: "other", label: "其他" },
];

export interface MaterialCell {
  category: string;
  label: string;
  uploaded: boolean;
  fileType: string;
  downloadUrl: string;
  contentType: string;
}

export function materialFileType(name: string | null | undefined): string {
  if (!name) {
    return "文件";
  }
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) {
    return "文件";
  }
  return name.slice(dot + 1).toUpperCase();
}

export function buildMaterialCells(attachments: Attachment[]): {
  cells: MaterialCell[];
  count: number;
} {
  const dispatchFiles = attachments.filter((item) => item.stage === "dispatch");
  const cells = MATERIAL_DEFINITIONS.map((definition) => {
    const file = dispatchFiles.find((item) => item.category === definition.category);
    return {
      category: definition.category,
      label: definition.label,
      uploaded: Boolean(file),
      fileType: file ? materialFileType(file.original_name) : "",
      downloadUrl: file ? file.download_url : "",
      contentType: file ? file.content_type : "",
    };
  });
  return { cells, count: cells.filter((item) => item.uploaded).length };
}

export interface ContextLines {
  loanLine: string;
  appointmentLine: string;
  storeLine: string;
}

export function buildContextLines(order: Order): ContextLines {
  const commercial = order.commercial_loan_amount
    ? formatWan(order.commercial_loan_amount)
    : order.loan_amount
      ? formatWan(order.loan_amount)
      : "—";
  const fund = order.fund_loan_amount ? formatWan(order.fund_loan_amount) : "—";
  let loanLine = "";
  if (order.loan_method === "组合贷") {
    loanLine = `组合贷 · 商贷 ${commercial} 万 / 公积金 ${fund} 万`;
  } else if (order.loan_method === "公积金") {
    loanLine = `公积金 · 公积金 ${fund} 万`;
  } else {
    loanLine = `纯商贷 · 商贷 ${commercial} 万`;
  }

  const appointmentParts: string[] = [];
  if (order.appointment_date) {
    const time = order.appointment_time ? ` ${order.appointment_time.slice(0, 5)}` : "";
    appointmentParts.push(`${formatDate(order.appointment_date)}${time}`);
  }
  if (order.appointment_address) {
    appointmentParts.push(order.appointment_address);
  }

  const storeParts = [order.store_name || ""];
  if (order.agent_name) {
    storeParts.push(`经纪人 ${order.agent_name}`);
  }

  return {
    loanLine,
    appointmentLine: appointmentParts.join(" · "),
    storeLine: storeParts.filter(Boolean).join(" · "),
  };
}

export interface DispatchFormInput {
  bankBranchId: number;
  officerId: number;
  followUpId: number;
  appointmentDate: string;
  appointmentTime: string;
  appointmentAddress: string;
  salesId: number;
  supervision: Supervision;
  supervisionAgency: SupervisionAgency | "";
  supervisionAgencyName: string;
  loanMethod: LoanMethod;
  commercialInput: string;
  fundInput: string;
  orderLoanMethod: LoanMethod | null;
}

export interface ValidationResult {
  errors: Record<string, string>;
  firstField: string;
}

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

function isPositiveAmount(value: string): boolean {
  return AMOUNT_PATTERN.test(value) && Number(value) > 0;
}

export function validateDispatchForm(input: DispatchFormInput): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.bankBranchId) {
    errors.bank_branch_id = "请选择办理银行";
  }
  if (!input.officerId) {
    errors.officer_id = "请选择信贷员";
  }
  if (!input.followUpId) {
    errors.follow_up_id = "请选择跟单人";
  }
  if (!input.appointmentDate) {
    errors.appointment_date = "请选择预约签单日期";
  }
  if (!input.appointmentTime) {
    errors.appointment_time = "请选择预约签单时间";
  }
  if (input.appointmentAddress.trim().length < 2) {
    errors.appointment_address = "签单地址至少 2 个字";
  }
  if (!input.salesId) {
    errors.sales_id = "请选择业务员";
  }
  const needsAgency = input.supervision === "纯监管" || input.supervision === "带押过户";
  if (needsAgency && !input.supervisionAgency) {
    errors.supervision_agency = "请选择过户公司";
  }
  if (needsAgency && input.supervisionAgency === "其他" && !input.supervisionAgencyName.trim()) {
    errors.supervision_agency_name = "请填写过户公司名称";
  }

  // 纯贷模式忽略被锁定一侧的占位 0，避免误报「公积金须大于 0」。
  const commercial = input.loanMethod === "公积金" ? "" : input.commercialInput.trim();
  const fund = input.loanMethod === "商贷" ? "" : input.fundInput.trim();
  if (commercial && !isPositiveAmount(commercial)) {
    errors.commercial_loan_amount = "商贷金额须大于 0，最多 2 位小数";
  }
  if (fund && !isPositiveAmount(fund)) {
    errors.fund_loan_amount = "公积金须大于 0，最多 2 位小数";
  }
  if (input.loanMethod === "组合贷") {
    if (commercial || fund) {
      if (!commercial) {
        errors.commercial_loan_amount = "组合贷需填写商贷金额";
      }
      if (!fund) {
        errors.fund_loan_amount = "组合贷需填写公积金金额";
      }
    } else if (input.orderLoanMethod !== "组合贷") {
      errors.commercial_loan_amount = "组合贷需填写商贷金额";
      errors.fund_loan_amount = "组合贷需填写公积金金额";
    }
  }

  const order = [
    "bank_branch_id",
    "officer_id",
    "follow_up_id",
    "appointment_date",
    "appointment_time",
    "appointment_address",
    "sales_id",
    "supervision_agency",
    "supervision_agency_name",
    "commercial_loan_amount",
    "fund_loan_amount",
  ];
  const firstField = order.find((key) => errors[key]) || "";
  return { errors, firstField };
}

export function computeTotalText(
  order: Order | null,
  loanMethod: LoanMethod,
  commercialInput: string,
  fundInput: string,
): string {
  const commercial = commercialInput.trim();
  const fund = fundInput.trim();
  if (!commercial && !fund) {
    return order && order.loan_amount ? formatWan(order.loan_amount) : "—";
  }
  if (loanMethod === "商贷") {
    const value = commercial ? wanToYuan(commercial) : "";
    return value ? formatWan(value) : order && order.loan_amount ? formatWan(order.loan_amount) : "—";
  }
  if (loanMethod === "公积金") {
    const value = fund ? wanToYuan(fund) : "";
    return value ? formatWan(value) : order && order.loan_amount ? formatWan(order.loan_amount) : "—";
  }
  const total = addYuan(
    commercial ? wanToYuan(commercial) : "0",
    fund ? wanToYuan(fund) : "0",
  );
  return total ? formatWan(total) : "—";
}

export interface DispatchPayloadInput extends DispatchFormInput {
  receiverId: number;
}

export function buildDispatchPayload(
  input: DispatchPayloadInput,
): components["schemas"]["OrderDispatch"] {
  const needsAgency = input.supervision === "纯监管" || input.supervision === "带押过户";
  const payload: components["schemas"]["OrderDispatch"] = {
    bank_branch_id: input.bankBranchId,
    officer_id: input.officerId,
    follow_up_id: input.followUpId,
    receiver_id: input.receiverId || null,
    supervision: input.supervision,
    supervision_agency: needsAgency ? (input.supervisionAgency as SupervisionAgency) : null,
    supervision_agency_name:
      needsAgency && input.supervisionAgency === "其他"
        ? input.supervisionAgencyName.trim()
        : null,
    appointment_date: input.appointmentDate || null,
    appointment_time: input.appointmentTime || null,
    appointment_address: input.appointmentAddress.trim() || null,
    sales_id: input.salesId || null,
    loan_method: input.loanMethod,
  };
  const commercial = input.commercialInput.trim();
  const fund = input.fundInput.trim();
  if (input.loanMethod === "组合贷" && (commercial || fund)) {
    payload.commercial_loan_amount = wanToYuan(commercial) || "0";
    payload.fund_loan_amount = wanToYuan(fund) || "0";
  } else if (input.loanMethod === "商贷" && commercial) {
    payload.commercial_loan_amount = wanToYuan(commercial);
    payload.fund_loan_amount = "0";
  } else if (input.loanMethod === "公积金" && fund) {
    payload.fund_loan_amount = wanToYuan(fund);
    payload.commercial_loan_amount = "0";
  }
  return payload;
}

export const SUPERVISION_OPTIONS: Supervision[] = ["暂不确定", "不监管", "纯监管", "带押过户"];
export const AGENCY_OPTIONS: SupervisionAgency[] = ["置业担保", "同策", "其他"];
export const LOAN_METHODS: LoanMethod[] = ["组合贷", "商贷", "公积金"];

const FIELD_SELECTORS: Record<string, string> = {
  bank_branch_id: "#field-bank_branch_id",
  officer_id: "#field-officer_id",
  follow_up_id: "#field-follow_up_id",
  appointment_date: "#field-appointment_date",
  appointment_time: "#field-appointment_time",
  appointment_address: "#field-appointment_address",
  sales_id: "#field-sales_id",
  supervision_agency: "#field-supervision_agency",
  supervision_agency_name: "#field-supervision_agency_name",
  loan_method: "#field-loan_method",
  commercial_loan_amount: "#field-commercial_loan_amount",
  fund_loan_amount: "#field-fund_loan_amount",
  loan_amount: "#field-loan_amount",
};

export function scrollToDispatchField(field: string): void {
  const selector = FIELD_SELECTORS[field];
  if (!selector) {
    return;
  }
  setTimeout(() => {
    wx.pageScrollTo({ selector, duration: 300 });
  }, 50);
}
