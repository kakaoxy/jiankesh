/** 签单确认页初始 data（字段与 WXML 绑定名一致）。 */
import { todayISO } from "../../../utils/format";
import {
  AGENCY_OPTIONS,
  LOAN_METHODS,
  MARRIAGE_OPTIONS,
  SUPERVISION_OPTIONS,
  WORK_OPTIONS,
  blankSignForm,
  buildPolicyView,
} from "./helpers";
import type { SignPageData } from "./page-context";

const idlePolicy = { status: "idle", data: null, message: "请先选择银行和金额" } as const;

export const PAGE_DATA: SignPageData = {
  orderKey: "",
  loading: true,
  loadError: "",
  blocked: false,
  blockMessage: "",
  order: null,
  form: blankSignForm(),
  errors: {},
  submitting: false,
  submitError: "",
  idempotencyKey: "",
  today: todayISO(),
  stores: [],
  agents: [],
  branches: [],
  officers: [],
  storePicker: false,
  agentPicker: false,
  branchPicker: false,
  officerPicker: false,
  orderNoSheet: false,
  orderNoDraft: "",
  suggestedOrderNo: "",
  policyState: { status: "idle", data: null, message: "请先选择银行和金额" },
  policyView: buildPolicyView(idlePolicy, blankSignForm()),
  customerNameMasked: "",
  ctxLine: "",
  signWeekday: "",
  loanTotalText: "—",
  supervisionEcho: "待选择",
  contractRequired: false,
  loanMethods: LOAN_METHODS,
  supervisionOptions: SUPERVISION_OPTIONS,
  agencyOptions: AGENCY_OPTIONS,
  marriageOptions: MARRIAGE_OPTIONS,
  workOptions: WORK_OPTIONS,
};
