/**
 * 业务确认页动作（032 §5.5）：头卡/只读态、经纪人、商户政策、驳回弹层与确认提交。
 * 页面 index 只保留生命周期与事件编排。
 */
import {
  displayName,
  formatDate,
  formatDateTime,
  formatWan,
  formatYuan,
} from "../../../utils/format";
import { createAgent, loadAgents } from "../../../utils/options";
import { canBusinessConfirm, type Order } from "../../../utils/order";
import {
  createIdempotencyKey,
  errorMessage,
  isApiError,
  request,
} from "../../../utils/request";
import type { LoginUser } from "../../../utils/auth";
import {
  buildLedgerPayload,
  computePolicyPreview,
  policyFromLedger,
  salesPolicyView,
  validatePolicy,
  type MerchantLedger,
  type PolicyForm,
} from "./helpers";
import type { ApprovalRow, BusinessConfirmData } from "./page-data";

export interface BusinessConfirmPage {
  data: BusinessConfirmData;
  setData(patch: Record<string, unknown>, callback?: () => void): void;
}

// ---------- 头卡 / 只读态 ----------
export function applyHeader(page: BusinessConfirmPage, order: Order): void {
  const rejected = order.approval_result === "rejected";
  const headerLabel = rejected ? "审批未通过" : "审批通过";
  const metaPrefix = rejected ? "审批未通过" : "审批通过";
  const rows: ApprovalRow[] = [
    {
      key: "commercial",
      label: "批复商贷",
      value: order.approval_commercial_amount
        ? `${formatWan(order.approval_commercial_amount)} 万`
        : "0 万",
      sub: "",
      sum: false,
    },
    {
      key: "fund",
      label: "批公积金",
      value: order.approval_fund_amount ? `${formatWan(order.approval_fund_amount)} 万` : "0 万",
      sub: "",
      sum: false,
    },
    {
      key: "total",
      label: "审批总额",
      value: order.approval_amount ? `${formatWan(order.approval_amount)} 万` : "0 万",
      sub: "",
      sum: true,
    },
    {
      key: "condition",
      label: "放款条件",
      value: order.disbursement_condition || "—",
      sub: "",
      sum: false,
    },
    {
      key: "applied",
      label: "申请时",
      value: order.loan_amount ? `${formatWan(order.loan_amount)} 万` : "—",
      sub: "报单",
      sum: false,
    },
  ];
  page.setData({
    order,
    orderNo: order.order_no || "还没编号",
    pillText: headerLabel,
    pillTone: rejected ? "red" : "blue",
    nameLine: displayName(order.customer_name),
    metaLine: `${metaPrefix} ${formatDate(order.approval_date, true) || "—"} · 对接门店 ${order.store_name || "—"}`,
    approvalRows: rows,
    costText: order.has_cost ? `¥${formatYuan(order.cost_amount)}` : "无",
    costSub: order.has_cost ? "签单时" : "",
    salesPolicy: salesPolicyView(order),
    readonly: false,
  });
}

export function applyReadonly(page: BusinessConfirmPage, order: Order, user: LoginUser): void {
  const confirmed = order.business_confirm === "confirmed";
  page.setData({
    user,
    order,
    readonly: true,
    policy: policyFromLedger(null),
    readonlyTitle: confirmed
      ? `${order.business_confirmed_by_name || user.name} 已确认`
      : "已驳回",
    readonlyNote: confirmed
      ? formatDateTime(order.business_confirmed_at)
      : `驳回原因：${order.business_confirm_reason || "—"}`,
    rejectReasonView: confirmed ? "" : order.business_confirm_reason || "",
    agentName: order.agent_name || "—",
  });
  const preview = computePolicyPreview(order, policyFromLedger(null));
  page.setData({
    previewRows: preview.rows,
    previewTotal: preview.total,
    previewBase: preview.baseText,
  });
  loadLedger(page, order, true);
}

export async function loadAgentOptions(page: BusinessConfirmPage, order: Order): Promise<void> {
  if (!order.store_id) {
    page.setData({ agentOptions: [], agentLoadError: "本单没有签单门店，无法选择经纪人" });
    return;
  }
  try {
    const options = await loadAgents(order.store_id);
    const current = options.find((item) => item.id === order.agent_id);
    page.setData({
      agentOptions: options,
      agentId: current ? current.id : 0,
      agentName: current ? current.name : "",
      agentHint: order.agent_id && !current ? "原经纪人已停用，请重新选择" : "",
      agentLoadError: "",
    });
  } catch (error) {
    page.setData({ agentOptions: [], agentLoadError: errorMessage(error) });
  }
}

export async function loadLedger(
  page: BusinessConfirmPage,
  order: Order,
  readonly = false,
): Promise<void> {
  try {
    const ledger = await request<MerchantLedger>(`/orders/${order.id}/merchant-ledger`);
    const policy = policyFromLedger(ledger);
    const preview = computePolicyPreview(order, policy);
    page.setData({
      ledgerLoaded: true,
      ledgerError: "",
      policy,
      previewRows: preview.rows,
      previewTotal: preview.total,
      previewBase: preview.baseText,
      policyDisabled: false,
    });
    if (!readonly) {
      page.setData({ ledgerDirty: false, ledgerSaved: false });
    }
  } catch (error) {
    if (readonly) {
      // 只读页账本拉不到时不显示 0 假数，合计显「—」。
      page.setData({ ledgerError: errorMessage(error), previewRows: [], previewTotal: "—" });
      return;
    }
    const preview = computePolicyPreview(order, policyFromLedger(null));
    page.setData({
      ledgerLoaded: false,
      ledgerError: errorMessage(error),
      policyDisabled: true,
      previewRows: preview.rows,
      previewTotal: preview.total,
      previewBase: preview.baseText,
    });
  }
}

// ---------- 经纪人 ----------
export function openAgentPicker(page: BusinessConfirmPage): void {
  if (page.data.readonly) {
    return;
  }
  page.setData({ agentPickerShow: true });
}

export function closeAgentPicker(page: BusinessConfirmPage): void {
  page.setData({ agentPickerShow: false });
}

export function selectAgent(page: BusinessConfirmPage, id: number, name: string): void {
  page.setData({
    agentId: id,
    agentName: name,
    agentHint: "",
    agentError: "",
    agentPickerShow: false,
  });
}

export function openCreateAgent(page: BusinessConfirmPage): void {
  page.setData({
    agentPickerShow: false,
    createAgentShow: true,
    createAgentName: "",
    createAgentPhone: "",
    createAgentError: "",
  });
}

export function closeCreateAgent(page: BusinessConfirmPage): void {
  page.setData({ createAgentShow: false });
}

export function updateCreateAgentName(page: BusinessConfirmPage, value: string): void {
  page.setData({ createAgentName: value, createAgentError: "" });
}

export function updateCreateAgentPhone(page: BusinessConfirmPage, value: string): void {
  page.setData({ createAgentPhone: value });
}

export async function confirmCreateAgent(page: BusinessConfirmPage): Promise<void> {
  const order = page.data.order;
  if (!order) {
    return;
  }
  if (!order.store_id) {
    page.setData({ createAgentError: "本单没有签单门店，无法新建经纪人" });
    return;
  }
  const name = page.data.createAgentName.trim();
  if (name.length < 2 || name.length > 20) {
    page.setData({ createAgentError: "经纪人姓名需 2–20 个字" });
    return;
  }
  if (page.data.createAgentPhone.length > 20) {
    page.setData({ createAgentError: "电话不能超过 20 个字符" });
    return;
  }
  page.setData({ creatingAgent: true, createAgentError: "" });
  try {
    const option = await createAgent({
      storeId: order.store_id,
      name,
      phone: page.data.createAgentPhone.trim() || undefined,
    });
    page.setData({
      createAgentShow: false,
      creatingAgent: false,
      agentOptions: [...page.data.agentOptions, option],
      agentId: option.id,
      agentName: option.name,
      agentHint: "",
      agentError: "",
    });
    wx.showToast({ title: "经纪人已新建", icon: "none" });
  } catch (error) {
    if (isApiError(error) && error.fieldErrors.name) {
      page.setData({ createAgentError: error.fieldErrors.name });
    } else {
      page.setData({ createAgentError: errorMessage(error) });
    }
    page.setData({ creatingAgent: false });
  }
}

// ---------- 商户政策 ----------
function refreshPolicy(page: BusinessConfirmPage, policy: PolicyForm): void {
  const order = page.data.order;
  if (!order) {
    return;
  }
  const preview = computePolicyPreview(order, policy);
  page.setData({
    policy,
    previewRows: preview.rows,
    previewTotal: preview.total,
    previewBase: preview.baseText,
    ledgerDirty: true,
    ledgerSaved: false,
  });
}

export function updatePolicyInput(
  page: BusinessConfirmPage,
  field: keyof PolicyForm,
  value: string,
): void {
  if (page.data.policyDisabled) {
    return;
  }
  const policy = { ...page.data.policy, [field]: value } as PolicyForm;
  refreshPolicy(page, policy);
  page.setData({ [`policyErrors.${field}`]: "" });
}

export function togglePolicy(
  page: BusinessConfirmPage,
  field: string,
  value: string,
): void {
  if (page.data.policyDisabled) {
    return;
  }
  if (field === "stage_enabled") {
    refreshPolicy(page, { ...page.data.policy, stage_enabled: value === "1" });
  } else if (field === "special_enabled") {
    refreshPolicy(page, { ...page.data.policy, special_enabled: value === "1" });
  } else if (field === "adjust_direction") {
    refreshPolicy(page, {
      ...page.data.policy,
      adjust_direction: value === "decrease" ? "decrease" : "increase",
    });
  }
}

// ---------- 驳回 ----------
export function openReject(page: BusinessConfirmPage): void {
  if (page.data.submitting) {
    return;
  }
  page.setData({
    rejectShow: true,
    rejectReason: "",
    rejectError: "",
    rejectKey: createIdempotencyKey(),
  });
}

export function closeReject(page: BusinessConfirmPage): void {
  if (page.data.rejectSubmitting) {
    return;
  }
  page.setData({ rejectShow: false });
}

export function updateRejectReason(page: BusinessConfirmPage, value: string): void {
  page.setData({ rejectReason: value, rejectError: "" });
}

export async function confirmReject(page: BusinessConfirmPage): Promise<void> {
  if (page.data.rejectSubmitting) {
    return;
  }
  const reason = page.data.rejectReason.trim();
  if (!reason) {
    page.setData({ rejectError: "请填写驳回原因" });
    return;
  }
  if (reason.length > 200) {
    page.setData({ rejectError: "驳回原因不能超过 200 字" });
    return;
  }
  page.setData({ rejectSubmitting: true });
  try {
    await request<Order>(`/orders/${page.data.orderId}/business-confirm`, {
      method: "POST",
      data: { result: "rejected", reason },
      idempotencyKey: page.data.rejectKey,
    });
    page.setData({ rejectShow: false, rejectSubmitting: false });
    wx.showToast({ title: "已驳回，等跟单处理", icon: "none" });
    setTimeout(() => redirectToDetail(page), 800);
  } catch (error) {
    page.setData({ rejectSubmitting: false });
    if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
      page.setData({
        rejectError: error.fieldErrors.reason || error.fieldErrors.result || errorMessage(error),
      });
      return;
    }
    page.setData({ rejectError: errorMessage(error) });
  }
}

// ---------- 确认 ----------
const POLICY_SELECTOR: Record<string, string> = {
  points_rate: "#bc-points",
  stage_amount: "#bc-stage-amount",
  special_amount: "#bc-special-amount",
  adjust_amount: "#bc-adjust-amount",
};

function focusPolicyError(errors: Record<string, string>): void {
  const first = Object.keys(errors)[0];
  const selector = POLICY_SELECTOR[first] || "#bc-policy";
  wx.nextTick(() => {
    wx.pageScrollTo({ selector, offsetTop: -120, duration: 220, fail: () => undefined });
  });
}

export async function confirmBusiness(page: BusinessConfirmPage): Promise<void> {
  if (!page.data.agentId) {
    page.setData({ agentError: "对接经纪人必填", agentPickerShow: true });
    return;
  }
  const policyErrors = validatePolicy(page.data.policy);
  page.setData({ policyErrors });
  if (Object.keys(policyErrors).length > 0) {
    focusPolicyError(policyErrors);
    wx.showToast({ title: "请检查商户政策填写", icon: "none" });
    return;
  }
  page.setData({ submitting: true, submitError: "", agentError: "" });
  try {
    if (page.data.ledgerDirty && !page.data.ledgerSaved && !page.data.policyDisabled) {
      await request<MerchantLedger>(`/orders/${page.data.orderId}/merchant-ledger`, {
        method: "PUT",
        data: buildLedgerPayload(page.data.policy),
        idempotencyKey: page.data.submitKey,
      });
      page.setData({ ledgerSaved: true });
    }
    await request<Order>(`/orders/${page.data.orderId}/business-confirm`, {
      method: "POST",
      data: { result: "confirmed", agent_id: page.data.agentId },
      idempotencyKey: page.data.submitKey,
    });
    page.setData({ submitting: false });
    wx.showToast({ title: "已确认", icon: "none" });
    setTimeout(() => redirectToDetail(page), 800);
  } catch (error) {
    page.setData({ submitting: false });
    if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
      const fieldErrors = error.fieldErrors;
      const policyKeys = [
        "points_rate",
        "stage_amount",
        "special_amount",
        "adjust_amount",
        "adjust_direction",
      ];
      const nextPolicyErrors: Record<string, string> = {};
      let agentMessage = "";
      let other = "";
      Object.keys(fieldErrors).forEach((key) => {
        if (key === "agent_id") {
          agentMessage = fieldErrors[key];
        } else if (policyKeys.indexOf(key) >= 0) {
          nextPolicyErrors[key] = fieldErrors[key];
        } else {
          other = fieldErrors[key];
        }
      });
      page.setData({
        policyErrors: nextPolicyErrors,
        agentError: agentMessage,
        submitError: other,
        agentPickerShow: Boolean(agentMessage),
      });
      if (Object.keys(nextPolicyErrors).length > 0) {
        focusPolicyError(nextPolicyErrors);
      }
      return;
    }
    page.setData({ submitError: errorMessage(error) });
    wx.showToast({ title: errorMessage(error), icon: "none" });
  }
}

export function redirectToDetail(page: BusinessConfirmPage): void {
  wx.redirectTo({ url: `/pages/order/detail/index?id=${page.data.orderId}&mode=sales` });
}

/** 判断能否进入可编辑确认（rejected 单同表，见 §5.15）。 */
export function isEditable(order: Order): boolean {
  return canBusinessConfirm(order);
}
