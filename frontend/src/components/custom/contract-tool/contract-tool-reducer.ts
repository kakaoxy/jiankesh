import { cleanAmount } from "@/lib/contract-tool/amount.ts";
import { clauseBlocks } from "@/lib/contract-tool/clause-doc.ts";
import { buildPaymentDoc } from "@/lib/contract-tool/payment-doc.ts";
import { buildSupplementDoc } from "@/lib/contract-tool/supplement-doc.ts";
import {
  createClauseForm,
  createErrorsState,
  createPaymentForm,
  createResultsState,
  createSnapshotsState,
  createSupplementForm,
} from "@/lib/contract-tool/state.ts";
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
  ValidationErrors,
} from "@/lib/contract-tool/types.ts";
import { clearRelatedErrors, validateClause, validatePayment, validateSupplement } from "@/lib/contract-tool/validation.ts";
import type { ContractToolFileCatalogResponse } from "@/lib/api/contract-tool";

export type FilesStatus = "idle" | "loading" | "success" | "error";

export type FilesState = {
  status: FilesStatus;
  data: ContractToolFileCatalogResponse | null;
  message: string;
  query: string;
  group: string;
};

export type AmountField = "deposit" | "downPayment" | "downPaymentTotal" | "secondPayment" | "tailAmount";

export type WorkspaceState = {
  tab: TabId;
  payment: PaymentForm;
  supplement: SupplementForm;
  clause: ClauseForm;
  results: ResultsState;
  snapshots: SnapshotsState;
  errors: ErrorsState;
  highlight: boolean;
  copiedKey: TextTabId | null;
  resetOpen: boolean;
  files: FilesState;
};

export function createInitialWorkspaceState(): WorkspaceState {
  return {
    tab: "payment",
    payment: createPaymentForm(),
    supplement: createSupplementForm(),
    clause: createClauseForm(),
    results: createResultsState(),
    snapshots: createSnapshotsState(),
    errors: createErrorsState(),
    highlight: true,
    copiedKey: null,
    resetOpen: false,
    files: { status: "idle", data: null, message: "", query: "", group: "all" },
  };
}

export type ContractToolAction =
  | { type: "SET_TAB"; tab: TabId }
  | { type: "SET_PAYMENT_FIELD"; patch: Partial<PaymentForm> }
  | { type: "SET_SUPPLEMENT_FIELD"; patch: Partial<SupplementForm> }
  | { type: "SET_CLAUSE_FIELD"; patch: Partial<ClauseForm> }
  | { type: "SET_AMOUNT"; key: AmountField; raw: string }
  | { type: "GENERATE"; mod: TextTabId }
  | { type: "TOGGLE_HIGHLIGHT" }
  | { type: "SET_COPIED"; key: TextTabId | null }
  | { type: "OPEN_RESET" }
  | { type: "CLOSE_RESET" }
  | { type: "CONFIRM_RESET" }
  | { type: "FILES_LOAD_START" }
  | { type: "FILES_LOAD_SUCCESS"; data: ContractToolFileCatalogResponse }
  | { type: "FILES_LOAD_ERROR"; message: string }
  | { type: "SET_FILE_QUERY"; query: string }
  | { type: "SET_FILE_GROUP"; group: string }
  | { type: "CLEAR_FILE_FILTERS" };

function buildResult(mod: TextTabId, state: WorkspaceState): { result: ModuleResult; errors: ValidationErrors } {
  if (mod === "payment") {
    const errors = validatePayment(state.payment);
    if (Object.keys(errors).length) return { result: { ok: false }, errors };
    const doc = buildPaymentDoc(state.payment);
    return { result: { ok: true, blocks: doc.blocks, count: doc.count }, errors };
  }
  if (mod === "supplement") {
    const errors = validateSupplement(state.supplement);
    if (Object.keys(errors).length) return { result: { ok: false }, errors };
    const doc = buildSupplementDoc(state.supplement);
    return { result: { ok: true, blocks: doc.blocks, count: doc.count }, errors };
  }
  const errors = validateClause(state.clause);
  if (Object.keys(errors).length) return { result: { ok: false }, errors };
  return { result: { ok: true, blocks: clauseBlocks(state.clause.selected), count: 3 }, errors };
}

function freshFormFor(mod: TextTabId): PaymentForm | SupplementForm | ClauseForm {
  if (mod === "payment") return createPaymentForm();
  if (mod === "supplement") return createSupplementForm();
  return createClauseForm();
}

export function contractToolReducer(state: WorkspaceState, action: ContractToolAction): WorkspaceState {
  switch (action.type) {
    case "SET_TAB":
      return { ...state, tab: action.tab, copiedKey: null, resetOpen: false };
    case "SET_PAYMENT_FIELD": {
      const payment = { ...state.payment, ...action.patch };
      return {
        ...state,
        payment,
        errors: { ...state.errors, payment: clearRelatedErrors("payment", payment, state.errors.payment, Object.keys(action.patch)) },
        copiedKey: null,
      };
    }
    case "SET_SUPPLEMENT_FIELD": {
      const supplement = { ...state.supplement, ...action.patch };
      return {
        ...state,
        supplement,
        errors: { ...state.errors, supplement: clearRelatedErrors("supplement", supplement, state.errors.supplement, Object.keys(action.patch)) },
        copiedKey: null,
      };
    }
    case "SET_CLAUSE_FIELD": {
      const clause = { ...state.clause, ...action.patch };
      return { ...state, clause, errors: { ...state.errors, clause: clearRelatedErrors("clause", clause, state.errors.clause, Object.keys(action.patch)) }, copiedKey: null };
    }
    case "SET_AMOUNT": {
      const payment = { ...state.payment, [action.key]: cleanAmount(action.raw) };
      return {
        ...state,
        payment,
        errors: { ...state.errors, payment: clearRelatedErrors("payment", payment, state.errors.payment, [action.key]) },
        copiedKey: null,
      };
    }
    case "GENERATE": {
      const { result, errors } = buildResult(action.mod, state);
      const next: WorkspaceState = {
        ...state,
        results: { ...state.results, [action.mod]: result },
        errors: { ...state.errors, [action.mod]: errors },
        copiedKey: null,
      };
      if (result.ok) {
        const form = action.mod === "payment" ? state.payment : action.mod === "supplement" ? state.supplement : state.clause;
        next.snapshots = { ...state.snapshots, [action.mod]: JSON.stringify(form) };
      }
      return next;
    }
    case "TOGGLE_HIGHLIGHT":
      return { ...state, highlight: !state.highlight };
    case "SET_COPIED":
      return { ...state, copiedKey: action.key };
    case "OPEN_RESET":
      return { ...state, resetOpen: true };
    case "CLOSE_RESET":
      return { ...state, resetOpen: false };
    case "CONFIRM_RESET": {
      const mod = state.tab === "files" ? null : state.tab;
      if (!mod) return { ...state, resetOpen: false };
      return {
        ...state,
        [mod]: freshFormFor(mod),
        results: { ...state.results, [mod]: null },
        errors: { ...state.errors, [mod]: {} },
        copiedKey: null,
        resetOpen: false,
      } as WorkspaceState;
    }
    case "FILES_LOAD_START":
      return { ...state, files: { ...state.files, status: "loading", message: "" } };
    case "FILES_LOAD_SUCCESS":
      return { ...state, files: { ...state.files, status: "success", data: action.data, message: "" } };
    case "FILES_LOAD_ERROR":
      return { ...state, files: { ...state.files, status: "error", message: action.message } };
    case "SET_FILE_QUERY":
      return { ...state, files: { ...state.files, query: action.query } };
    case "SET_FILE_GROUP":
      return { ...state, files: { ...state.files, group: action.group } };
    case "CLEAR_FILE_FILTERS":
      return { ...state, files: { ...state.files, query: "", group: "all" } };
    default:
      return state;
  }
}
