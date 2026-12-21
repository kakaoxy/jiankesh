import type {
  ClauseForm,
  ErrorsState,
  ModuleResult,
  PaymentForm,
  ResultsState,
  SnapshotsState,
  SupplementForm,
  TabId,
  TextTabId,
} from "./types.ts";

export const CONTRACT_TOOL_TABS: { id: TabId; label: string }[] = [
  { id: "clause", label: "违约条款" },
  { id: "supplement", label: "补充条款一" },
  { id: "payment", label: "付款协议" },
  { id: "files", label: "协议等文件" },
];

export function createPaymentForm(): PaymentForm {
  return {
    mortgage: null,
    buyerLoan: null,
    deposit: "",
    downPayment: "",
    downPaymentTime: "签订本合同后当日内",
    downPaymentTotal: "",
    secondPayment: "",
    secondPaymentTime: "甲乙双方共赴该不动产所在区不动产登记事务中心申请办理产权过户当日内",
    hasTail: null,
    tailAmount: "",
    tailRetained: null,
    custodian: null,
    custodianCompany: "",
    handoverTimeWithTail: "待甲方收到除尾款以外的所有房价款后七日内",
    handoverTimeNoTail: "待甲方收到所有房价款后七日内",
  };
}

export function createSupplementForm(): SupplementForm {
  return {
    propertyFee: null,
    household: null,
    relocation: null,
    householdMoveOutDate: "办理产权过户手续之前",
    buyerCount: null,
  };
}

export function createClauseForm(): ClauseForm {
  return { selected: null };
}

export function createResultsState(): ResultsState {
  return { payment: null, supplement: null, clause: null };
}

export function createErrorsState(): ErrorsState {
  return { payment: {}, supplement: {}, clause: {} };
}

export function createSnapshotsState(): SnapshotsState {
  return { payment: null, supplement: null, clause: null };
}

/** 任一模块有非默认输入或已生成结果 → 退出前必须二次确认。 */
export function hasAnyContractToolContent(
  payment: PaymentForm,
  supplement: SupplementForm,
  clause: ClauseForm,
  results: ResultsState,
): boolean {
  if (JSON.stringify(payment) !== JSON.stringify(createPaymentForm())) return true;
  if (JSON.stringify(supplement) !== JSON.stringify(createSupplementForm())) return true;
  if (JSON.stringify(clause) !== JSON.stringify(createClauseForm())) return true;
  return results.payment !== null || results.supplement !== null || results.clause !== null;
}

export type StatusTone = "grey" | "red" | "amber" | "green";
export type PreviewStatus = { tone: StatusTone; text: string };

/** 状态胶囊：尚未生成 / 未生成·缺少 N 项 / 待生成 / 有未生成的修改 / 已生成·共 N 条。 */
export function getPreviewStatus(result: ModuleResult | null, errorCount: number, dirty: boolean): PreviewStatus {
  if (!result) return { tone: "grey", text: "尚未生成" };
  if (!result.ok) {
    return errorCount > 0
      ? { tone: "red", text: "未生成 · 缺少 " + errorCount + " 项" }
      : { tone: "grey", text: "待生成" };
  }
  if (dirty) return { tone: "amber", text: "有未生成的修改" };
  return { tone: "green", text: "已生成 · 共 " + result.count + " 条" };
}

export function isDirty(result: ModuleResult | null, snapshot: string | null, form: object): boolean {
  return !!(result && result.ok && snapshot !== JSON.stringify(form));
}

export function toTextTab(tab: TabId): TextTabId | null {
  return tab === "files" ? null : tab;
}
