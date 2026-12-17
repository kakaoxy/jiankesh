import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import type { LoanCount, LoanMethod, Marriage, Supervision, WorkType } from "@/lib/orders/types";

export type SalesOption = {
  id: number;
  name: string;
};

export type BankOption = {
  id: number;
  short_name: string;
};

export type FormState = {
  signDate: string;
  signTime: string;
  address: string;
  storeId: number | null;
  agentId: number | null;
  salesId: number | null;
  contractAmount: string;
  amount: string;
  commercialAmount: string;
  fundAmount: string;
  loanMethod: LoanMethod | "";
  loanCount: LoanCount | "";
  multiChild: boolean;
  intentBankId: string;
  clientName: string;
  clientIdCard: string;
  clientPhone: string;
  marriage: Marriage | "";
  work: WorkType | "";
  supervision: Supervision;
  agency: string;
  remark: string;
};

export const INITIAL_FORM: FormState = {
  signDate: "",
  signTime: "",
  address: "",
  storeId: null,
  agentId: null,
  salesId: null,
  contractAmount: "",
  amount: "",
  commercialAmount: "",
  fundAmount: "",
  loanMethod: "商贷",
  loanCount: "",
  multiChild: false,
  intentBankId: "",
  clientName: "",
  clientIdCard: "",
  clientPhone: "",
  marriage: "",
  work: "",
  supervision: "暂不确定",
  agency: "",
  remark: "",
};

export const REPORT_SLOTS = ATTACHMENT_CATEGORIES.dispatch.map((category) => ({
  stage: "dispatch" as const,
  category,
}));

export type FieldErrors = Partial<Record<keyof FormState, string>>;

/** 表单错误键 → 控件 id；本地校验按错误对象键顺序取首错，服务端 422 按此顺序取首错。 */
export const FIELD_FOCUS: Record<keyof FormState, string> = {
  signDate: "new-sign-date",
  signTime: "new-sign-time",
  address: "new-address",
  storeId: "new-store",
  agentId: "new-agent",
  salesId: "new-sales",
  contractAmount: "new-contract",
  amount: "new-amount",
  commercialAmount: "new-commercial",
  fundAmount: "new-fund",
  loanMethod: "new-loan-method",
  loanCount: "new-loan-count",
  multiChild: "new-multi-child",
  intentBankId: "new-intent",
  clientName: "new-client",
  clientIdCard: "new-idcard",
  clientPhone: "new-phone",
  marriage: "new-marriage",
  work: "new-work",
  supervision: "new-supervision",
  agency: "new-agency",
  remark: "new-remark",
};
