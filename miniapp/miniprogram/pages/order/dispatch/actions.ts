/**
 * 派单页纯状态辅助：选择器解析与选中补丁、监管/机构展示、复制文案、表单输入与提交错误合并。
 * 页面 index 只保留生命周期与事件编排，交互行为与文案保持不变。
 */
import type { LoginUser } from "../../../utils/auth";
import { buildDispatchCopyText } from "../../../utils/dispatch-copy";
import { yuanToWanInput } from "../../../utils/format";
import type { Order } from "../../../utils/order";
import type { OptionItem } from "../../../utils/options";
import { isApiError } from "../../../utils/request";
import type { PickerField, PickerState } from "./defaults";
import type { DispatchFormInput, LoanMethod, Supervision, SupervisionAgency } from "./helpers";

export interface PickerSource {
  bankOptions: OptionItem[];
  bankBranchId: number;
  officerOptions: OptionItem[];
  officerId: number;
  followOptions: OptionItem[];
  followUpId: number;
  receiverId: number;
  salesOptions: OptionItem[];
  salesId: number;
}

export interface PickerOpenResult {
  picker?: PickerState;
  toast?: string;
}

/** 打开选择器：按字段取当前选项与已选值；未选银行时选信贷员只提示不打开。 */
export function resolvePickerOpen(field: PickerField, data: PickerSource): PickerOpenResult {
  let title = "";
  let options: OptionItem[] = [];
  let selectedId = 0;
  if (field === "bank") {
    title = "选择办理银行";
    options = data.bankOptions;
    selectedId = data.bankBranchId;
  } else if (field === "officer") {
    if (!data.bankBranchId) {
      return { toast: "先选办理银行" };
    }
    title = "选择信贷员";
    options = data.officerOptions;
    selectedId = data.officerId;
  } else if (field === "follow") {
    title = "选择跟单人";
    options = data.followOptions;
    selectedId = data.followUpId;
  } else if (field === "receiver") {
    title = "选择接待人";
    options = data.followOptions;
    selectedId = data.receiverId;
  } else if (field === "sales") {
    title = "选择业务员";
    options = data.salesOptions;
    selectedId = data.salesId;
  }
  return { picker: { show: true, title, field, options, selectedId } };
}

export interface PickerSelectDetail {
  id: number;
  name: string;
  item?: OptionItem;
}

export interface PickerSelectResult {
  patch: Record<string, unknown> | null;
  loadOfficerId: number | null;
}

/** 选择器选中后的数据补丁；选银行需清空信贷员并回载该机构信贷员候选。 */
export function buildPickerSelectPatch(
  field: PickerField,
  selection: PickerSelectDetail,
  me: LoginUser | null,
): PickerSelectResult {
  const { id, name, item } = selection;
  if (field === "bank") {
    return {
      patch: {
        bankBranchId: id,
        bankName: name,
        bankShortName: (item && item.short) || "",
        officerId: 0,
        officerName: "",
        officerPhone: "",
        officerOptions: [],
        "errors.bank_branch_id": "",
        "errors.officer_id": "",
      },
      loadOfficerId: id,
    };
  }
  if (field === "officer") {
    return {
      patch: {
        officerId: id,
        officerName: name,
        officerPhone: (item && item.sub) || "",
        "errors.officer_id": "",
      },
      loadOfficerId: null,
    };
  }
  if (field === "follow") {
    return {
      patch: {
        followUpId: id,
        followUpName: name,
        followUpIsSelf: Boolean(me && me.id === id),
        "errors.follow_up_id": "",
      },
      loadOfficerId: null,
    };
  }
  if (field === "receiver") {
    return { patch: { receiverId: id, receiverName: name }, loadOfficerId: null };
  }
  if (field === "sales") {
    return {
      patch: {
        salesId: id,
        salesName: name,
        salesIsSelf: Boolean(me && me.id === id),
        "errors.sales_id": "",
      },
      loadOfficerId: null,
    };
  }
  return { patch: null, loadOfficerId: null };
}

export function buildSupervisionPatch(
  value: Supervision,
  currentAgency: SupervisionAgency | "",
): Record<string, unknown> {
  const needsAgency = value === "纯监管" || value === "带押过户";
  return {
    supervision: value,
    needsAgency,
    ...(needsAgency ? {} : { supervisionAgency: "", supervisionAgencyName: "" }),
    supervisionDisplay:
      needsAgency && currentAgency ? `${value} · ${currentAgency}` : value,
    "errors.supervision_agency": "",
    "errors.supervision_agency_name": "",
  };
}

export function buildAgencyPatch(
  value: SupervisionAgency,
  supervision: Supervision,
): Record<string, unknown> {
  return {
    supervisionAgency: value,
    ...(value === "其他" ? {} : { supervisionAgencyName: "" }),
    supervisionDisplay: `${supervision} · ${value}`,
    "errors.supervision_agency": "",
    "errors.supervision_agency_name": "",
  };
}

export function buildAgencyNamePatch(
  value: string,
  supervision: Supervision,
  currentAgency: SupervisionAgency | "",
): Record<string, unknown> {
  return {
    supervisionAgencyName: value,
    supervisionDisplay: `${supervision} · ${value || currentAgency || "其他"}`,
    "errors.supervision_agency_name": "",
  };
}

export interface CopyOrderInfoSource {
  order: Order | null;
  appointmentAddress: string;
  appointmentDate: string;
  appointmentTime: string;
  loanMethod: LoanMethod;
  commercialInput: string;
  fundInput: string;
  bankShortName: string;
}

/** 039：复制当前派单信息（取当前表单值 + 订单值），提交前即可发送。 */
export function buildCopyOrderInfo(data: CopyOrderInfoSource): string | null {
  const order = data.order;
  if (!order) {
    return null;
  }
  const orderCommercial = order.commercial_loan_amount ?? order.loan_amount;
  const orderFund = order.fund_loan_amount ?? order.loan_amount;
  return buildDispatchCopyText({
    address: data.appointmentAddress,
    contactName: order.contact_name || order.agent_name || "",
    contactPhone: order.contact_phone || "",
    appointmentDate: data.appointmentDate,
    appointmentTime: data.appointmentTime,
    contractYuan: order.contract_amount,
    loanMethod: data.loanMethod,
    commercialWan: data.commercialInput.trim() || yuanToWanInput(orderCommercial),
    fundWan: data.fundInput.trim() || yuanToWanInput(orderFund),
    marriage: order.marriage,
    bankShort: data.bankShortName,
    note: order.special_note,
  });
}

export interface DispatchFormSource {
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
  order: Order | null;
}

export function buildDispatchFormInput(data: DispatchFormSource): DispatchFormInput {
  return {
    bankBranchId: data.bankBranchId,
    officerId: data.officerId,
    followUpId: data.followUpId,
    appointmentDate: data.appointmentDate,
    appointmentTime: data.appointmentTime,
    appointmentAddress: data.appointmentAddress,
    salesId: data.salesId,
    supervision: data.supervision,
    supervisionAgency: data.supervisionAgency,
    supervisionAgencyName: data.supervisionAgencyName,
    loanMethod: data.loanMethod,
    commercialInput: data.commercialInput,
    fundInput: data.fundInput,
    orderLoanMethod: data.order ? data.order.loan_method : null,
  };
}

export interface MergedFieldErrors {
  errors: Record<string, string>;
  firstField: string;
}

/** 提交失败时的字段错误合并：有 fieldErrors 就地映射并定位首个字段，否则返回 null 走 toast。 */
export function mergeFieldErrors(
  current: Record<string, string>,
  error: unknown,
): MergedFieldErrors | null {
  if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
    const errors = { ...current };
    Object.keys(error.fieldErrors).forEach((key) => {
      errors[key] = error.fieldErrors[key];
    });
    return { errors, firstField: Object.keys(error.fieldErrors)[0] };
  }
  return null;
}

export function cancelReasonError(reason: string): string {
  return reason.length < 2 || reason.length > 200 ? "请填写 2–200 字的取消原因" : "";
}
