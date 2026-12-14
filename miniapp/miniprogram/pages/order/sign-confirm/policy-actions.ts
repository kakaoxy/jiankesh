/** 签单页政策解析编排：防抖、切换机构/日期/金额重解析、选中项收敛。 */
import { errorMessage, request } from "../../../utils/request";
import {
  amountToYuanParam,
  buildPolicyView,
  policyBaseWan,
  type PolicyResolveResponse,
} from "./helpers";
import type { SignPageContext } from "./page-context";

const POLICY_DEBOUNCE_MS = 300;
let policyTimer: number | null = null;
let policySeq = 0;

export function clearPolicyTimer(): void {
  if (policyTimer !== null) {
    clearTimeout(policyTimer);
    policyTimer = null;
  }
  policySeq += 1;
}

export function schedulePolicyResolve(page: SignPageContext): void {
  if (policyTimer !== null) {
    clearTimeout(policyTimer);
  }
  // 机构/日期/金额一变，旧政策立即失效，避免 300ms 防抖窗口内用旧政策提交。
  page.setData(
    { policyState: { status: "loading", data: null, message: "" } },
    () => applyPolicyView(page),
  );
  policyTimer = setTimeout(() => {
    policyTimer = null;
    void resolvePolicy(page);
  }, POLICY_DEBOUNCE_MS) as unknown as number;
}

export async function resolvePolicy(page: SignPageContext): Promise<void> {
  const form = page.data.form;
  const branchId = form.bankBranchId;
  const baseWan = policyBaseWan(form);
  if (!branchId) {
    page.setData(
      { policyState: { status: "idle", data: null, message: "请先选择办理银行" } },
      () => applyPolicyView(page),
    );
    return;
  }
  if (Number(baseWan) <= 0 && form.loanMethod !== "公积金") {
    page.setData(
      { policyState: { status: "idle", data: null, message: "先选银行和金额" } },
      () => applyPolicyView(page),
    );
    return;
  }
  const seq = policySeq + 1;
  policySeq = seq;
  page.setData(
    { policyState: { status: "loading", data: page.data.policyState.data, message: "" } },
    () => applyPolicyView(page),
  );
  try {
    const data = await request<PolicyResolveResponse>(
      `/banks/branches/${branchId}/policies/resolve?sign_date=${encodeURIComponent(
        form.signDate,
      )}&min_loan_amount=${amountToYuanParam(baseWan)}`,
    );
    if (seq !== policySeq) {
      return;
    }
    page.setData({ policyState: { status: "ready", data, message: data.message || "" } }, () =>
      applyPolicyView(page),
    );
  } catch (error) {
    if (seq !== policySeq) {
      return;
    }
    page.setData(
      { policyState: { status: "error", data: null, message: errorMessage(error) } },
      () => applyPolicyView(page),
    );
  }
}

export function applyPolicyView(page: SignPageContext): void {
  const state = page.data.policyState;
  let form = page.data.form;
  let view = buildPolicyView(state, form);
  if (state.status === "ready" && state.data && state.data.matched) {
    if (!view.pubAvailable && view.priAvailable && form.side === "pub") {
      form = { ...form, side: "pri", pubSubsidy: false };
    } else if (!view.priAvailable && view.pubAvailable && form.side === "pri") {
      form = { ...form, side: "pub", pubSubsidy: false };
    }
    view = buildPolicyView(state, form);
    if (!view.subsidyAvailable && form.pubSubsidy) {
      form = { ...form, pubSubsidy: false };
    }
    if (!view.stageAvailable && form.stageApplied) {
      form = { ...form, stageApplied: false };
    }
    if (!view.specialAvailable && form.specialApplied) {
      form = { ...form, specialApplied: false };
    }
    view = buildPolicyView(state, form);
  }
  if (view.canSubmit && page.data.errors.sales_policy_side) {
    const errors = { ...page.data.errors };
    delete errors.sales_policy_side;
    page.setData({ form, policyView: view, errors });
    return;
  }
  page.setData({ form, policyView: view });
}
