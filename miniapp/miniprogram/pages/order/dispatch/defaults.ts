import type { OptionItem } from "../../../utils/options";
import type { Order } from "../../../utils/order";
import {
  AGENCY_OPTIONS,
  LOAN_METHODS,
  SUPERVISION_OPTIONS,
  type LoanMethod,
  type MaterialGroup,
  type Supervision,
  type SupervisionAgency,
} from "./helpers";

export type PickerField = "" | "bank" | "officer" | "follow" | "receiver" | "sales";

export interface PickerState {
  show: boolean;
  title: string;
  field: PickerField;
  options: OptionItem[];
  selectedId: number;
}

export function createDispatchData() {
  return {
    orderKey: "",
    loading: true,
    error: "",
    order: null as Order | null,
    orderName: "",
    orderNo: "",
    contextLoanLine: "",
    contextAppointmentLine: "",
    contextStoreLine: "",
    materialsOpen: false,
    materialGroups: [] as MaterialGroup[],
    materialStats: { categories: 0, files: 0 },
    uploadingText: "",
    /** 一轮上传（多选逐份）进行中：阻止同时发起第二轮，避免进度文案互相覆盖。 */
    uploadingMaterials: false,
    canUploadMaterials: false,
    bankOptions: [] as OptionItem[],
    bankBranchId: 0,
    bankName: "",
    bankShortName: "",
    officerOptions: [] as OptionItem[],
    officerId: 0,
    officerName: "",
    officerPhone: "",
    supervisionOptions: SUPERVISION_OPTIONS,
    supervision: "暂不确定" as Supervision,
    agencyOptions: AGENCY_OPTIONS,
    supervisionAgency: "" as SupervisionAgency | "",
    supervisionAgencyName: "",
    needsAgency: false,
    supervisionDisplay: "暂不确定",
    loanMethods: LOAN_METHODS,
    loanMethod: "商贷" as LoanMethod,
    commercialInput: "",
    fundInput: "",
    totalText: "—",
    followOptions: [] as OptionItem[],
    followUpId: 0,
    followUpName: "",
    followUpIsSelf: false,
    receiverId: 0,
    receiverName: "",
    salesOptions: [] as OptionItem[],
    salesId: 0,
    salesName: "",
    salesIsSelf: false,
    appointmentDate: "",
    appointmentTime: "",
    appointmentAddress: "",
    picker: {
      show: false,
      title: "",
      field: "" as PickerField,
      options: [] as OptionItem[],
      selectedId: 0,
    } as PickerState,
    errors: {} as Record<string, string>,
    submitting: false,
    cancelSheet: false,
    cancelSubtitle: "",
    cancelReason: "",
    cancelError: "",
    cancelSubmitting: false,
    idempotencyKey: "",
    cancelIdempotencyKey: "",
  };
}
