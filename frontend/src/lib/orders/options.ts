// 订单枚举常量：仅保留与后端枚举一致、与机构/门店/人员主数据无关的选项。
import type { ApprovalCondition, LoanCount, LoanMethod, Marriage, Supervision, WorkType } from "./types";

export const LOAN_METHODS: LoanMethod[] = ["组合贷", "商贷", "公积金"];

export const LOAN_COUNTS: LoanCount[] = ["首套", "二套"];

export const MARRIAGES: Marriage[] = ["已婚", "未婚", "离异"];

export const APPROVAL_CONDITIONS: ApprovalCondition[] = ["收件收据放款", "新产证放款"];

export const SUPERVISIONS: Supervision[] = ["暂不确定", "不监管", "纯监管", "带押过户"];

/** 签单确认的监管口径：订单在此成立，不允许“暂不确定”。 */
export const SIGN_SUPERVISIONS: Supervision[] = ["不监管", "纯监管", "带押过户"];

export const AGENCIES = ["置业担保", "同策"];

export const WORK_TYPES: WorkType[] = ["上班族", "企业主", "灵活就业", "其他"];
