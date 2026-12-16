/** 页面数据/上下文类型：供拆分后的动作模块共享（避免 Page 方法堆在单文件）。 */
import type { OptionItem } from "../../../utils/options";
import type { Order, PolicyState, PolicyView, SignForm } from "./types";

export interface SignPageData {
  orderKey: string;
  loading: boolean;
  loadError: string;
  blocked: boolean;
  blockMessage: string;
  order: Order | null;
  form: SignForm;
  errors: Record<string, string>;
  submitting: boolean;
  submitError: string;
  idempotencyKey: string;
  today: string;
  stores: OptionItem[];
  agents: OptionItem[];
  branches: OptionItem[];
  officers: OptionItem[];
  storePicker: boolean;
  agentPicker: boolean;
  branchPicker: boolean;
  officerPicker: boolean;
  orderNoSheet: boolean;
  orderNoDraft: string;
  suggestedOrderNo: string;
  policyState: PolicyState;
  policyView: PolicyView;
  customerNameMasked: string;
  ctxLine: string;
  signWeekday: string;
  loanTotalText: string;
  supervisionEcho: string;
  /** 报单未带有效合同价（为空或 <=0）时，签单确认必须补填合同价。 */
  contractRequired: boolean;
  loanMethods: readonly string[];
  supervisionOptions: readonly string[];
  agencyOptions: readonly string[];
  marriageOptions: readonly string[];
  workOptions: readonly string[];
}

/** Page 实例在模块函数中只需要 data 与 setData。 */
export interface SignPageContext {
  data: SignPageData;
  setData(data: WechatMiniprogram.IAnyObject, callback?: () => void): void;
}
