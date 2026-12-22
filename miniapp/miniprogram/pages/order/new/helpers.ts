/**
 * 新建报单（032 §5.3）纯函数：默认值、前端校验、OrderCreate 组装、展示换算。
 * 表单金额统一以「万」录入，提交前经 wanToYuan 换为元字符串（Decimal 口径，禁止浮点直算）。
 */
import type { components } from "../../../../types/api";
import type { LoginUser } from "../../../utils/auth";
import { addYuan, formatWan, wanToYuan, weekdayLabel } from "../../../utils/format";
import {
  DISPATCH_SLOTS,
  formatFileSize,
  type AttachmentCategory,
  type PickedFile,
} from "../../../utils/attachments";

export interface OptionItem {
  id: number;
  name: string;
  sub?: string;
}

export type LoanMethod = "组合贷" | "商贷" | "公积金";
export type LoanCount = "首套" | "二套";
export type Marriage = "未婚" | "已婚" | "离异";
export type WorkType = "上班族" | "企业主" | "灵活就业" | "其他";
export type Supervision = "暂不确定" | "不监管" | "纯监管" | "带押过户";
export type SupervisionAgency = "置业担保" | "同策" | "其他";
export type AdjustDirection = "increase" | "decrease";

export interface NewOrderForm {
  store_id: number;
  store_name: string;
  agent_id: number;
  agent_name: string;
  appointment_address: string;
  appointment_date: string;
  appointment_time: string;
  loan_method: LoanMethod;
  /** 以下金额字段均为「万」字符串。 */
  commercial_amount: string;
  fund_amount: string;
  intention_bank_id: number;
  intention_bank_name: string;
  sales_id: number;
  sales_name: string;
  contract_amount: string;
  loan_count: LoanCount | "";
  multi_child: boolean;
  supervision: Supervision;
  supervision_agency: SupervisionAgency | "";
  supervision_agency_name: string;
  customer_name: string;
  customer_phone: string;
  customer_id_card: string;
  marriage: Marriage | "";
  work_type: WorkType | "";
  special_note: string;
  /** 商户账本选填（§6.2）：创建成功后单独 PUT 账本，不进 OrderCreate。 */
  merchant_points: string;
  merchant_stage: boolean;
  merchant_special: boolean;
  merchant_adjust_direction: AdjustDirection;
  merchant_adjust_amount: string;
}

/** 038：一类可多份，草稿按「分类 → 文件列表」组织。 */
export type DraftFileStatus = "ready" | "uploading" | "done" | "failed";

export interface DraftAttachmentFile {
  tempId: string;
  path: string;
  name: string;
  sizeText: string;
  status: DraftFileStatus;
  statusText: string;
  error: string;
}

export interface AttachmentSlotDraft {
  category: AttachmentCategory;
  label: string;
  files: DraftAttachmentFile[];
}

export interface AttachmentStats {
  /** 已传分类数（口径同后端按分类聚合）。 */
  categories: number;
  /** 已选/已传总份数。 */
  files: number;
}

const DRAFT_STATUS_TEXT: Record<DraftFileStatus, string> = {
  ready: "待上传",
  uploading: "上传中…",
  done: "已上传",
  failed: "没传上",
};

export function draftStatusText(status: DraftFileStatus): string {
  return DRAFT_STATUS_TEXT[status];
}

export type FormErrors = Record<string, string>;

export const LOAN_METHODS: { value: LoanMethod; label: string }[] = [
  { value: "组合贷", label: "组合贷" },
  { value: "商贷", label: "商贷" },
  { value: "公积金", label: "公积金" },
];

export const MARRIAGE_OPTIONS: Marriage[] = ["未婚", "已婚", "离异"];
export const WORK_OPTIONS: WorkType[] = ["上班族", "企业主", "灵活就业", "其他"];
export const LOAN_COUNT_OPTIONS: LoanCount[] = ["首套", "二套"];
export const SUPERVISION_OPTIONS: Supervision[] = ["暂不确定", "不监管", "纯监管", "带押过户"];
export const SUPERVISION_AGENCY_OPTIONS: SupervisionAgency[] = ["置业担保", "同策", "其他"];

export function defaultForm(user: LoginUser): NewOrderForm {
  return {
    store_id: 0,
    store_name: "",
    agent_id: 0,
    agent_name: "",
    appointment_address: "",
    appointment_date: "",
    appointment_time: "",
    loan_method: "商贷",
    commercial_amount: "",
    fund_amount: "",
    intention_bank_id: 0,
    intention_bank_name: "",
    sales_id: user.id,
    sales_name: user.name,
    contract_amount: "",
    loan_count: "首套",
    multi_child: false,
    supervision: "暂不确定",
    supervision_agency: "",
    supervision_agency_name: "",
    customer_name: "",
    customer_phone: "",
    customer_id_card: "",
    marriage: "",
    work_type: "上班族",
    special_note: "",
    merchant_points: "",
    merchant_stage: false,
    merchant_special: false,
    merchant_adjust_direction: "increase",
    merchant_adjust_amount: "",
  };
}

export function emptyAttachments(): AttachmentSlotDraft[] {
  return DISPATCH_SLOTS.map((slot) => ({
    category: slot.category,
    label: slot.label,
    files: [],
  }));
}

export function attachmentStats(list: AttachmentSlotDraft[]): AttachmentStats {
  let categories = 0;
  let files = 0;
  list.forEach((item) => {
    if (item.files.length > 0) {
      categories += 1;
      files += item.files.length;
    }
  });
  return { categories, files };
}

function createTempFileId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 追加多份文件到某分类（草稿状态 ready，提交成功后逐份上传）。 */
export function appendPickedFiles(
  slot: AttachmentSlotDraft,
  picked: PickedFile[],
): AttachmentSlotDraft {
  const files = picked.map((file) => ({
    tempId: createTempFileId(),
    path: file.path,
    name: file.name,
    sizeText: formatFileSize(file.size),
    status: "ready" as DraftFileStatus,
    statusText: draftStatusText("ready"),
    error: "",
  }));
  return { ...slot, files: slot.files.concat(files) };
}

export function removeDraftFile(
  slot: AttachmentSlotDraft,
  tempId: string,
): AttachmentSlotDraft {
  return { ...slot, files: slot.files.filter((file) => file.tempId !== tempId) };
}

export function dateMeta(iso: string): { text: string; weekday: string } {
  if (!iso) {
    return { text: "", weekday: "" };
  }
  return { text: iso, weekday: weekdayLabel(iso) };
}

/** 贷款总额（元字符串）与合计展示。金额均来自「万」输入，先转元再相加。 */
export function loanTotal(form: NewOrderForm): {
  yuan: string;
  hasValue: boolean;
  display: string;
  sub: string;
} {
  const commercialYuan = wanToYuan(form.commercial_amount);
  const fundYuan = wanToYuan(form.fund_amount);
  const commercialValid = Boolean(form.commercial_amount.trim()) && Boolean(commercialYuan);
  const fundValid = Boolean(form.fund_amount.trim()) && Boolean(fundYuan);
  if (!commercialValid && !fundValid) {
    return { yuan: "", hasValue: false, display: "—", sub: "" };
  }
  const totalYuan = addYuan(commercialValid ? commercialYuan : "0", fundValid ? fundYuan : "0");
  const parts: string[] = [];
  if (commercialValid) {
    parts.push(`商贷 ${formatWan(commercialYuan)} 万`);
  }
  if (fundValid) {
    parts.push(`公积金 ${formatWan(fundYuan)} 万`);
  }
  return {
    yuan: totalYuan,
    hasValue: true,
    display: `${formatWan(totalYuan)} 万`,
    sub: parts.join(" + "),
  };
}

const PHONE_RE = /^(?:1[3-9]\d{9}|0\d{2,3}\d{7,8}|1[3-9]\d\*{4}\d{4})$/;
const ID_CARD_RE = /^(?:\d{15}|\d{17}[\dXx]|\d{3}\*{6,}\d{4})$/;

export function isValidPhone(value: string): boolean {
  return PHONE_RE.test(value.replace(/[\s-]/g, ""));
}

export function isValidIdCard(value: string): boolean {
  return ID_CARD_RE.test(value.trim());
}

function positiveWan(value: string): boolean {
  const yuan = wanToYuan(value);
  return Boolean(yuan) && Number(yuan) > 0;
}

function amountFormatError(value: string): string {
  if (!value.trim()) {
    return "";
  }
  return wanToYuan(value) ? "" : "请输入正确的金额（万），最多 6 位小数";
}

export function validateNewOrder(form: NewOrderForm, canAttach: boolean, hasFile: boolean): FormErrors {
  const errors: FormErrors = {};
  if (!form.store_id) {
    errors.store_id = "请选择签单门店";
  }
  if (!form.appointment_date) {
    errors.appointment_date = "请选择签单日期";
  }
  if (!form.appointment_time) {
    errors.appointment_time = "请选择签单时间";
  }
  // 064：签单地址报单必填，2–200 字与派单/签单确认同值。
  const appointmentAddress = form.appointment_address.trim();
  if (!appointmentAddress) {
    errors.appointment_address = "请填写签单地址";
  } else if (appointmentAddress.length < 2) {
    errors.appointment_address = "签单地址至少 2 个字";
  }
  const commercialError = amountFormatError(form.commercial_amount);
  const fundError = amountFormatError(form.fund_amount);
  if (form.loan_method === "组合贷") {
    if (!positiveWan(form.commercial_amount)) {
      errors.commercial_amount = commercialError || "组合贷商贷金额必须大于 0";
    }
    if (!positiveWan(form.fund_amount)) {
      errors.fund_amount = fundError || "组合贷公积金金额必须大于 0";
    }
  } else if (form.loan_method === "商贷") {
    if (!positiveWan(form.commercial_amount)) {
      errors.commercial_amount = commercialError || "商贷金额必须大于 0";
    }
  } else {
    if (form.fund_amount.trim() && !positiveWan(form.fund_amount)) {
      errors.fund_amount = fundError || "公积金金额必须大于 0";
    }
  }
  const contractError = amountFormatError(form.contract_amount);
  if (form.contract_amount.trim() && (!positiveWan(form.contract_amount) || Boolean(contractError))) {
    errors.contract_amount = contractError || "合同价必须大于 0";
  } else if (form.contract_amount.trim()) {
    const total = loanTotal(form).yuan;
    const contractYuan = wanToYuan(form.contract_amount);
    if (total && contractYuan && Number(total) > Number(contractYuan)) {
      errors.contract_amount = "按揭金额不能大于合同价";
    }
  }
  const name = form.customer_name.trim();
  if (name && (name.length < 2 || name.length > 50)) {
    errors.customer_name = "姓名需 2–50 个字";
  }
  if (form.customer_phone.trim() && !isValidPhone(form.customer_phone)) {
    errors.customer_phone = "请填写正确的手机号或固话";
  }
  if (form.customer_id_card.trim() && !isValidIdCard(form.customer_id_card)) {
    errors.customer_id_card = "请填写 15/18 位身份证号（末位可为 X）";
  }
  if (
    (form.supervision === "纯监管" || form.supervision === "带押过户") &&
    !form.supervision_agency
  ) {
    errors.supervision_agency = "请选择过户公司";
  }
  if (form.supervision_agency === "其他" && !form.supervision_agency_name.trim()) {
    errors.supervision_agency_name = "请填写过户公司名称";
  }
  if (hasFile && !canAttach) {
    errors.attachments = "资料只能由当前登录的报单人上传，请清空资料或改回报单人";
  }
  return errors;
}

/** 422 fieldErrors 的接口字段名 → 表单字段名（032 §4.9）。 */
const API_FIELD_MAP: Record<string, string> = {
  store_id: "store_id",
  store_name: "store_id",
  agent_id: "agent_id",
  agent_name: "agent_id",
  appointment_date: "appointment_date",
  appointment_time: "appointment_time",
  appointment_address: "appointment_address",
  sales_id: "sales_id",
  loan_method: "loan_method",
  commercial_loan_amount: "commercial_amount",
  fund_loan_amount: "fund_amount",
  loan_amount: "loan_amount",
  contract_amount: "contract_amount",
  customer_name: "customer_name",
  customer_phone: "customer_phone",
  customer_id_card: "customer_id_card",
  marriage: "marriage",
  work_type: "work_type",
  special_note: "special_note",
  supervision: "supervision",
  supervision_agency: "supervision_agency",
  supervision_agency_name: "supervision_agency_name",
  intention_bank_id: "intention_bank_id",
};

export function mapApiFieldErrors(fieldErrors: Record<string, string>): FormErrors {
  const errors: FormErrors = {};
  Object.keys(fieldErrors).forEach((key) => {
    const field = API_FIELD_MAP[key];
    if (field && fieldErrors[key]) {
      errors[field] = fieldErrors[key];
    }
  });
  return errors;
}

/** 表单字段 → WXML 节点 id（422 首错滚动定位）。 */
export const FIELD_SELECTOR: Record<string, string> = {
  store_id: "new-store",
  agent_id: "new-agent",
  appointment_date: "new-date",
  appointment_time: "new-time",
  appointment_address: "new-address",
  sales_id: "new-sales",
  loan_method: "new-loan-method",
  commercial_amount: "new-commercial",
  fund_amount: "new-fund",
  contract_amount: "new-contract",
  customer_name: "new-name",
  customer_phone: "new-phone",
  customer_id_card: "new-idcard",
  marriage: "new-marriage",
  work_type: "new-work",
  special_note: "new-special",
  supervision: "new-supervision",
  supervision_agency: "new-agency",
  supervision_agency_name: "new-agency-name",
  intention_bank_id: "new-bank",
  attachments: "new-attachments",
};

/** 字段所在折叠组：422 时先展开再定位。 */
export const FIELD_GROUP: Record<string, "merchant" | "house" | "customer"> = {
  contract_amount: "house",
  loan_count: "house",
  multi_child: "house",
  supervision: "house",
  supervision_agency: "house",
  supervision_agency_name: "house",
  customer_name: "customer",
  customer_phone: "customer",
  customer_id_card: "customer",
  marriage: "customer",
  work_type: "customer",
  special_note: "customer",
  attachments: "customer",
};

export type OrderCreatePayload = components["schemas"]["OrderCreate"];

export function buildOrderCreate(form: NewOrderForm): OrderCreatePayload {
  const total = loanTotal(form);
  const isCombo = form.loan_method === "组合贷";
  const isCommercial = form.loan_method === "商贷";
  const isFund = form.loan_method === "公积金";
  const commercialYuan = isCommercial || isCombo ? wanToYuan(form.commercial_amount) || null : null;
  const fundYuan = isFund || isCombo ? wanToYuan(form.fund_amount) || null : null;
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  return {
    appointment_date: form.appointment_date,
    appointment_time: form.appointment_time,
    appointment_address: form.appointment_address.trim(),
    sales_id: form.sales_id || null,
    customer_name: form.customer_name.trim() || null,
    customer_phone: form.customer_phone.trim() || null,
    customer_id_card: form.customer_id_card.trim().toUpperCase() || null,
    marriage: form.marriage || null,
    work_type: form.work_type || null,
    special_note: form.special_note.trim() || null,
    store_id: form.store_id,
    store_name: form.store_name || null,
    agent_id: form.agent_id || null,
    agent_name: form.agent_name || null,
    contract_amount: form.contract_amount.trim() ? wanToYuan(form.contract_amount) : null,
    loan_method: form.loan_method,
    loan_amount: total.hasValue ? total.yuan : null,
    commercial_loan_amount: commercialYuan,
    fund_loan_amount: fundYuan,
    loan_count: form.loan_count || null,
    multi_child: form.multi_child,
    intention_bank_id: form.intention_bank_id || null,
    supervision: form.supervision,
    supervision_agency: needsAgency ? form.supervision_agency || null : null,
    supervision_agency_name:
      needsAgency && form.supervision_agency === "其他"
        ? form.supervision_agency_name.trim() || null
        : null,
  };
}
