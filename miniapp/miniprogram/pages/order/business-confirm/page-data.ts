/** 业务确认页数据结构（032 §5.5）：供页面 index 与 actions 共用，避免页面文件超 500 行。 */
import type { LoginUser } from "../../../utils/auth";
import type { OptionItem } from "../../../utils/options";
import type { Order } from "../../../utils/order";
import type { PolicyCalcRow, PolicyForm, SalesPolicyView } from "./helpers";

export interface ApprovalRow {
  key: string;
  label: string;
  value: string;
  sub: string;
  sum: boolean;
}

export interface BusinessConfirmData {
  loading: boolean;
  error: string;
  permissionError: boolean;
  orderId: number;
  order: Order | null;
  user: LoginUser | null;
  orderNo: string;
  pillText: string;
  pillTone: string;
  nameLine: string;
  metaLine: string;
  approvalRows: ApprovalRow[];
  costText: string;
  costSub: string;
  agentId: number;
  agentName: string;
  agentHint: string;
  agentError: string;
  agentOptions: OptionItem[];
  agentPickerShow: boolean;
  agentLoadError: string;
  policy: PolicyForm;
  policyErrors: Record<string, string>;
  policyDisabled: boolean;
  ledgerError: string;
  ledgerLoaded: boolean;
  previewRows: PolicyCalcRow[];
  previewTotal: string;
  previewBase: string;
  salesPolicy: SalesPolicyView;
  readonly: boolean;
  readonlyTitle: string;
  readonlyNote: string;
  rejectReasonView: string;
  submitting: boolean;
  submitError: string;
  submitKey: string;
  ledgerDirty: boolean;
  ledgerSaved: boolean;
  rejectShow: boolean;
  rejectReason: string;
  rejectError: string;
  rejectKey: string;
  rejectSubmitting: boolean;
  createAgentShow: boolean;
  createAgentName: string;
  createAgentPhone: string;
  createAgentError: string;
  creatingAgent: boolean;
}

export function initialBusinessConfirmData(): BusinessConfirmData {
  return {
    loading: true,
    error: "",
    permissionError: false,
    orderId: 0,
    order: null,
    user: null,
    orderNo: "",
    pillText: "",
    pillTone: "blue",
    nameLine: "",
    metaLine: "",
    approvalRows: [],
    costText: "",
    costSub: "",
    agentId: 0,
    agentName: "",
    agentHint: "",
    agentError: "",
    agentOptions: [],
    agentPickerShow: false,
    agentLoadError: "",
    policy: {
      points_rate: "",
      stage_enabled: false,
      stage_amount: "",
      special_enabled: false,
      special_amount: "",
      adjust_direction: "increase",
      adjust_amount: "",
    },
    policyErrors: {},
    policyDisabled: false,
    ledgerError: "",
    ledgerLoaded: false,
    previewRows: [],
    previewTotal: "",
    previewBase: "",
    salesPolicy: { visible: false, rows: [], total: "" },
    readonly: false,
    readonlyTitle: "",
    readonlyNote: "",
    rejectReasonView: "",
    submitting: false,
    submitError: "",
    submitKey: "",
    ledgerDirty: false,
    ledgerSaved: false,
    rejectShow: false,
    rejectReason: "",
    rejectError: "",
    rejectKey: "",
    rejectSubmitting: false,
    createAgentShow: false,
    createAgentName: "",
    createAgentPhone: "",
    createAgentError: "",
    creatingAgent: false,
  };
}
