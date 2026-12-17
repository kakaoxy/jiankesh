/** 签单确认表单：初值、字段校验与提交组装（032 §5.14）。 */
import {
  formatDate,
  formatRate,
  formatWan,
  todayISO,
  wanToYuan,
  weekdayLabel,
  yuanToWanInput,
} from "../../../utils/format";
import { policyChoiceFrom } from "./policy";
import {
  AGENCY_OPTIONS,
  type LoanMethod,
  type Order,
  type PolicyState,
  type PolicyView,
  type SignConfirmPayload,
  type SignForm,
} from "./types";

export function blankSignForm(): SignForm {
  return {
    signDate: todayISO(),
    signAddress: "",
    propertyAddress: "",
    orderNo: "",
    storeId: 0,
    storeName: "",
    agentId: 0,
    agentName: "",
    bankBranchId: 0,
    bankName: "",
    officerId: 0,
    officerName: "",
    officerPhone: "",
    supervision: "",
    agency: "",
    agencyName: "",
    contractWan: "",
    loanMethod: "商贷",
    loanCount: "首套",
    commercialWan: "",
    fundWan: "0",
    customerName: "",
    customerPhone: "",
    customerIdCard: "",
    customerIdCardLocked: false,
    marriage: "",
    workType: "上班族",
    specialNote: "",
    costIncurred: false,
    costAmount: "",
    costNote: "",
    side: "pub",
    stageApplied: false,
    specialApplied: false,
  };
}

/** 身份证仅展示前 6 后 4，已有值禁用输入（032 §4.5）。 */
export function maskIdCard(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  const text = value.trim().toUpperCase();
  if (!text || text.indexOf("*") >= 0) {
    return text;
  }
  if (text.length <= 10) {
    return text;
  }
  return `${text.slice(0, 6)}${"*".repeat(text.length - 10)}${text.slice(-4)}`;
}

export function initialSignForm(order: Order): SignForm {
  const method = (order.loan_method ?? "商贷") as LoanMethod;
  const knownAgencies = AGENCY_OPTIONS as readonly string[];
  const savedAgency = order.supervision_agency ?? "";
  const hasAgency = knownAgencies.indexOf(savedAgency) >= 0;
  const supervision =
    order.supervision && order.supervision !== "暂不确定" ? order.supervision : "";
  return {
    signDate: todayISO(),
    signAddress: order.sign_address ?? order.appointment_address ?? "",
    propertyAddress: order.property_address ?? "",
    orderNo: order.order_no ?? "",
    storeId: order.store_id ?? 0,
    storeName: order.store_name ?? "",
    agentId: order.agent_id ?? 0,
    agentName: order.agent_name ?? "",
    bankBranchId: order.bank_branch_id ?? 0,
    bankName: order.bank_full_name ?? order.bank_branch_name ?? order.bank_short_name ?? "",
    officerId: order.officer_id ?? 0,
    officerName: order.officer_name ?? "",
    officerPhone: order.officer_phone ?? "",
    supervision,
    agency: supervision && hasAgency ? savedAgency : "",
    agencyName: supervision && !hasAgency ? savedAgency : "",
    contractWan: order.contract_amount ? yuanToWanInput(order.contract_amount) : "",
    loanMethod: method,
    loanCount: order.loan_count ?? "首套",
    commercialWan:
      order.commercial_loan_amount !== null && order.commercial_loan_amount !== undefined
        ? yuanToWanInput(order.commercial_loan_amount)
        : method === "商贷" && order.loan_amount
          ? yuanToWanInput(order.loan_amount)
          : "0",
    fundWan:
      order.fund_loan_amount !== null && order.fund_loan_amount !== undefined
        ? yuanToWanInput(order.fund_loan_amount)
        : method === "公积金" && order.loan_amount
          ? yuanToWanInput(order.loan_amount)
          : "0",
    customerName: order.customer_name ?? "",
    customerPhone: order.customer_phone ?? "",
    customerIdCard: maskIdCard(order.customer_id_card),
    customerIdCardLocked: Boolean(order.customer_id_card),
    marriage: order.marriage ?? "",
    workType: order.work_type ?? "上班族",
    specialNote: order.special_note ?? "",
    costIncurred: order.has_cost,
    costAmount: order.cost_amount ? String(Number(order.cost_amount)) : "",
    costNote: order.cost_note ?? "",
    side: order.sales_policy_side ?? "pub",
    stageApplied: order.sales_stage_value !== null && order.sales_stage_value !== undefined,
    specialApplied:
      order.sales_special_value !== null && order.sales_special_value !== undefined,
  };
}

export function buildContextLine(order: Order): string {
  const method = order.loan_method ?? "商贷";
  const commercial = formatWan(order.commercial_loan_amount);
  const fund = formatWan(order.fund_loan_amount);
  const parts: string[] = [method];
  if (method === "组合贷") {
    if (commercial !== "—") {
      parts.push(`商贷 ${commercial} 万`);
    }
    if (fund !== "—") {
      parts.push(`公积金 ${fund} 万`);
    }
  } else if (method === "公积金") {
    if (fund !== "—") {
      parts.push(`${fund} 万`);
    }
  } else if (commercial !== "—") {
    parts.push(`${commercial} 万`);
  }
  const date = formatDate(order.appointment_date);
  const time = order.appointment_time ? order.appointment_time.slice(0, 5) : "";
  if (date) {
    parts.push(`预约 ${date}${time ? ` ${time}` : ""}`);
  }
  return parts.join(" · ");
}

export function normalizeYuan(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) {
    return "";
  }
  const fraction = (match[3] ?? "").padEnd(2, "0");
  return `${match[1]}${match[2]}.${fraction}`;
}

export function loanTotalWan(form: SignForm): string {
  if (form.loanMethod === "组合贷") {
    const total = (Number(form.commercialWan) || 0) + (Number(form.fundWan) || 0);
    return total > 0 ? String(Math.round(total * 10000) / 10000) : "";
  }
  if (form.loanMethod === "公积金") {
    return form.fundWan.trim();
  }
  return form.commercialWan.trim();
}

export function loanTotalText(form: SignForm): string {
  const total = loanTotalWan(form);
  return total && Number(total) > 0 ? `${formatRate(total)} 万` : "—";
}

export function supervisionEcho(form: SignForm): string {
  if (!form.supervision) {
    return "待选择";
  }
  if (form.supervision === "不监管") {
    return "不监管";
  }
  const agency = form.agency || "待选择过户公司";
  const name = form.agency === "其他" && form.agencyName.trim() ? ` · ${form.agencyName.trim()}` : "";
  return `${form.supervision} · ${agency}${name}`;
}

const PHONE_RE = /^(?:1[3-9]\d{9}|0\d{2,3}\d{7,8}|1[3-9]\d\*{4}\d{4})$/;
const ID_CARD_RE = /^(?:\d{15}|\d{17}[\dXx]|\d{3}\*{6,}\d{4})$/;

export function isValidPhone(value: string): boolean {
  return PHONE_RE.test(value.replace(/[\s-]/g, ""));
}

export function isValidIdCard(value: string): boolean {
  return ID_CARD_RE.test(value.trim());
}

export function orderNoError(value: string, signDate: string): string {
  const normalized = value.trim().toUpperCase();
  if (!/^JK(\d{6})(\d{3,})$/.test(normalized)) {
    return "订单编号格式不正确，应为 JK+签单年月+至少 3 位序号";
  }
  const month = normalized.slice(2, 8);
  const expected = signDate.slice(0, 7).replace("-", "");
  if (month !== expected) {
    return "订单编号年月需与签单日期一致";
  }
  return "";
}

export function validateSignForm(
  form: SignForm,
  order: Order,
  policyView: PolicyView,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.signDate) {
    errors.sign_date = "请选择签单日期";
  } else if (form.signDate > todayISO()) {
    errors.sign_date = "签单日期不能晚于今天";
  }
  const address = form.signAddress.trim();
  if (!address) {
    errors.sign_address = "请填写签单地址";
  } else if (address.length < 2) {
    errors.sign_address = "签单地址至少 2 个字";
  } else if (address.length > 200) {
    errors.sign_address = "签单地址不超过 200 字";
  }
  if (!form.storeId) {
    errors.store_id = "请选择签单门店";
  }
  if (!form.bankBranchId) {
    errors.bank_branch_id = "请选择办理银行";
  }
  if (!form.officerId) {
    errors.officer_id = "请选择信贷员";
  }
  if (!form.supervision) {
    errors.supervision = "请选择过户方式";
  }
  if (form.supervision === "纯监管" || form.supervision === "带押过户") {
    if (!form.agency) {
      errors.supervision_agency = "请选择过户公司";
    } else if (form.agency === "其他" && !form.agencyName.trim()) {
      errors.supervision_agency_name = "请填写过户公司名称";
    }
  }
  if (form.orderNo.trim()) {
    const message = orderNoError(form.orderNo, form.signDate);
    if (message) {
      errors.order_no = message;
    }
  }
  const contractInput = form.contractWan.trim();
  const contract = Number(contractInput);
  const fallbackContract = Number(order.contract_amount ?? 0) / 10000;
  const hasFallbackContract = Number.isFinite(fallbackContract) && fallbackContract > 0;
  if (contractInput && !wanToYuan(contractInput)) {
    errors.contract_amount = "合同价格式不正确（最多 6 位小数）";
  } else if (contractInput && (!Number.isFinite(contract) || contract <= 0)) {
    errors.contract_amount = "合同价必须大于 0";
  } else if (!contractInput && !hasFallbackContract) {
    errors.contract_amount = "合同价必须大于 0";
  }
  if (!form.loanMethod) {
    errors.loan_method = "请选择贷款方式";
  }
  if (!form.loanCount) {
    errors.loan_count = "请选择贷款套数";
  }
  const commercial = Number(form.commercialWan) || 0;
  const fund = Number(form.fundWan) || 0;
  if (form.commercialWan.trim() && !wanToYuan(form.commercialWan)) {
    errors.commercial_loan_amount = "金额格式不正确（最多 6 位小数）";
  }
  if (form.fundWan.trim() && !wanToYuan(form.fundWan)) {
    errors.fund_loan_amount = "金额格式不正确（最多 6 位小数）";
  }
  if (form.loanMethod === "组合贷") {
    if (commercial <= 0) {
      errors.commercial_loan_amount = "组合贷商贷金额必须大于 0";
    }
    if (fund <= 0) {
      errors.fund_loan_amount = "组合贷公积金金额必须大于 0";
    }
  } else if (form.loanMethod === "商贷") {
    if (commercial <= 0) {
      errors.commercial_loan_amount = "商贷金额必须大于 0";
    }
  } else if (fund <= 0) {
    errors.fund_loan_amount = "公积金金额必须大于 0";
  }
  const total = Number(loanTotalWan(form)) || 0;
  const effectiveContract = contract > 0 ? contract : fallbackContract;
  if (effectiveContract > 0 && total > effectiveContract) {
    errors.loan_amount = "按揭金额不能大于合同价";
  }
  const name = form.customerName.trim();
  if (!name) {
    errors.customer_name = "请填写主贷人姓名";
  } else if (name.length < 2) {
    errors.customer_name = "姓名至少 2 个字";
  } else if (name.length > 50) {
    errors.customer_name = "姓名不超过 50 个字";
  }
  const phone = form.customerPhone.trim();
  if (phone && !isValidPhone(phone)) {
    errors.customer_phone = "请填写正确的手机号或固话";
  }
  if (!form.customerIdCardLocked) {
    const idCard = form.customerIdCard.trim();
    if (idCard && !isValidIdCard(idCard)) {
      errors.customer_id_card = "请填写 15/18 位身份证号（末位可为 X）";
    }
  }
  // 040：物业地址随客户信息区块校验，首错顺序排在客户字段之后。
  const property = form.propertyAddress.trim();
  if (!property) {
    errors.property_address = "请填写物业地址";
  } else if (property.length < 2) {
    errors.property_address = "物业地址至少 2 个字";
  } else if (property.length > 200) {
    errors.property_address = "物业地址不超过 200 字";
  }
  if (form.costIncurred) {
    const normalized = normalizeYuan(form.costAmount);
    if (!normalized) {
      errors.cost_amount = "有支出时请填写成本金额";
    } else if (Number(normalized) === 0) {
      errors.cost_amount = "有支出时成本金额不能为 0";
    }
  }
  if (!policyView.canSubmit) {
    errors.sales_policy_side =
      policyView.error || policyView.hint || "政策未匹配，暂不能提交";
  }
  return errors;
}

export function buildSignPayload(
  form: SignForm,
  order: Order,
  state: PolicyState,
): SignConfirmPayload {
  const choice = policyChoiceFrom(state, form);
  if (!choice) {
    throw new Error("政策未匹配");
  }
  const isCombo = form.loanMethod === "组合贷";
  const total = loanTotalWan(form);
  const totalYuan = wanToYuan(total) || "0";
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  const storeChanged = form.storeId !== (order.store_id ?? 0);
  const agentChanged = form.agentId !== (order.agent_id ?? 0);
  const fundOnly = form.loanMethod === "公积金";
  return {
    order_no: form.orderNo.trim().toUpperCase() || null,
    sign_date: form.signDate,
    sign_address: form.signAddress.trim(),
    property_address: form.propertyAddress.trim(),
    contract_amount: form.contractWan.trim() ? wanToYuan(form.contractWan) : null,
    loan_method: form.loanMethod,
    loan_amount: totalYuan,
    commercial_loan_amount: isCombo ? wanToYuan(form.commercialWan) : null,
    fund_loan_amount: isCombo ? wanToYuan(form.fundWan) : null,
    loan_count: form.loanCount,
    multi_child: order.multi_child,
    customer_name: form.customerName.trim(),
    customer_phone: form.customerPhone.trim() || null,
    customer_id_card: form.customerIdCardLocked
      ? order.customer_id_card
      : form.customerIdCard.trim().toUpperCase() || null,
    marriage: (form.marriage || null) as SignConfirmPayload["marriage"],
    work_type: (form.workType || null) as SignConfirmPayload["work_type"],
    special_note: form.specialNote.trim() || null,
    store_id: storeChanged && form.storeId ? form.storeId : null,
    agent_id: agentChanged && form.agentId ? form.agentId : null,
    bank_branch_id: form.bankBranchId || null,
    officer_id: form.officerId || null,
    sales_policy_side: form.side,
    sales_stage_applied: !fundOnly && form.stageApplied,
    sales_special_applied: !fundOnly && form.specialApplied,
    supervision: form.supervision as SignConfirmPayload["supervision"],
    supervision_agency: needsAgency
      ? (form.agency as SignConfirmPayload["supervision_agency"])
      : null,
    supervision_agency_name:
      needsAgency && form.agency === "其他" ? form.agencyName.trim() : null,
    has_cost: form.costIncurred,
    cost_amount: form.costIncurred ? normalizeYuan(form.costAmount) : "0",
    cost_note: form.costIncurred ? form.costNote.trim() || null : null,
  };
}

export function signDateLabel(value: string): string {
  return weekdayLabel(value);
}
