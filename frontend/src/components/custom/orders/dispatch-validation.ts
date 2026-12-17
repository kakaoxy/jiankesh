import type { ApiOrderDispatch } from "@/lib/orders/api";
import { optionalYuan } from "@/lib/orders/money";
import type {
  AppointmentDraft,
  AssignDraft,
  DispatchBranch,
  FieldErrors,
  LoanDraft,
} from "@/components/custom/orders/dispatch-types";

type OfficerOption = DispatchBranch["officers"][number];

export function validateDispatch({
  org,
  officer,
  assign,
  ownerOptions,
  needsAgency,
  appointment,
  loanMethod,
  commercialValue,
  fundValue,
  loan,
}: {
  org: DispatchBranch | undefined;
  officer: OfficerOption | undefined;
  assign: AssignDraft;
  ownerOptions: { id: number; name: string }[];
  needsAgency: boolean;
  appointment: AppointmentDraft;
  loanMethod: LoanDraft["loanMethod"];
  commercialValue: number;
  fundValue: number;
  loan: LoanDraft;
}): FieldErrors {
  const next: FieldErrors = {};
  if (!org) next.org = "请选择签单机构";
  else if (org.status !== "active" || org.bankStatus !== "active") {
    next.org = "机构或所属银行已停用，请刷新名册后重试";
  }
  if (!officer) next.officer = org && org.officers.length > 0 ? "请选择信贷员" : "该机构暂无在册信贷员，请先在信贷员名册新增";
  else if (officer.status !== "active") next.officer = "信贷员已离职，请刷新名册后重试";
  if (!assign.owner) next.owner = "请选择跟单人";
  else if (!ownerOptions.some((item) => item.name === assign.owner)) {
    next.owner = "跟单人不在可选名册中，请刷新名册后重试";
  }
  if (needsAgency && !assign.agency) next.agency = "请选择监管机构";
  if (needsAgency && assign.agency === "其他" && !assign.agencyName.trim()) next.agency = "请填写监管机构名称";
  if (!appointment.date) next.appointmentDate = "请选择预约日期";
  if (!appointment.time) next.appointmentTime = "请选择预约时间";
  const address = appointment.address.trim();
  if (!address) next.address = "请填写签单地址";
  else if (address.length < 2) next.address = "签单地址至少 2 个字";
  if (!appointment.salesId) next.sales = "请选择销售人";
  if (loanMethod === "组合贷") {
    const hasAny = loan.commercialAmount.trim() !== "" || loan.fundAmount.trim() !== "";
    if (hasAny) {
      if (!Number.isFinite(commercialValue) || commercialValue <= 0) {
        next.commercialAmount = "组合贷商贷金额必须大于 0";
      }
      if (!Number.isFinite(fundValue) || fundValue <= 0) {
        next.fundAmount = "组合贷公积金金额必须大于 0";
      }
    }
  } else if (loanMethod === "商贷") {
    if (
      loan.commercialAmount.trim() &&
      (!Number.isFinite(commercialValue) || commercialValue <= 0)
    ) {
      next.commercialAmount = "商贷金额必须大于 0";
    }
  } else if (loanMethod === "公积金") {
    if (loan.fundAmount.trim() && (!Number.isFinite(fundValue) || fundValue <= 0)) {
      next.fundAmount = "公积金金额必须大于 0";
    }
  }
  return next;
}

export function buildDispatchPayload({
  org,
  officer,
  ownerId,
  assign,
  needsAgency,
  appointment,
  address,
  loan,
  isCombo,
  isCommercial,
  isFund,
}: {
  org: DispatchBranch;
  officer: OfficerOption;
  ownerId: number;
  assign: AssignDraft;
  needsAgency: boolean;
  appointment: AppointmentDraft;
  address: string;
  loan: LoanDraft;
  isCombo: boolean;
  isCommercial: boolean;
  isFund: boolean;
}): ApiOrderDispatch {
  return {
    bank_branch_id: Number(org.id),
    officer_id: Number(officer.id),
    follow_up_id: ownerId,
    receiver_id: assign.receiverId ?? null,
    supervision: assign.supervision,
    supervision_agency: needsAgency
      ? assign.agency === "置业担保" || assign.agency === "同策"
        ? assign.agency
        : "其他"
      : null,
    supervision_agency_name:
      needsAgency && assign.agency !== "置业担保" && assign.agency !== "同策" ? assign.agencyName.trim() : null,
    appointment_date: appointment.date,
    appointment_time: appointment.time,
    appointment_address: address,
    sales_id: appointment.salesId,
    loan_method: loan.loanMethod || null,
    commercial_loan_amount: optionalYuan(loan.commercialAmount, isCombo || isCommercial),
    fund_loan_amount: optionalYuan(loan.fundAmount, isCombo || isFund),
  };
}

/** 服务端字段错误 → 本地表单字段。 */
export function mapDispatchFieldErrors(fieldErrors: Record<string, string>): FieldErrors {
  const mapped: FieldErrors = {};
  for (const [field, message] of Object.entries(fieldErrors)) {
    if (field === "bank_branch_id") mapped.org = message;
    else if (field === "officer_id") mapped.officer = message;
    else if (field === "follow_up_id") mapped.owner = message;
    else if (field === "appointment_date") mapped.appointmentDate = message;
    else if (field === "appointment_time") mapped.appointmentTime = message;
    else if (field === "appointment_address") mapped.address = message;
    else if (field === "sales_id") mapped.sales = message;
    else if (field === "commercial_loan_amount") mapped.commercialAmount = message;
    else if (field === "fund_loan_amount") mapped.fundAmount = message;
    else if (field === "loan_method") mapped.loanMethod = message;
    else if (field === "supervision") mapped.supervision = message;
    else if (field.startsWith("supervision")) mapped.agency = message;
  }
  return mapped;
}
