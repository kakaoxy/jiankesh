/** 签单确认页首屏数据加载：订单 + 门店/机构/经纪人/信贷员候选并行取。 */
import { ensureSession, hasPermission } from "../../../utils/auth";
import { displayName, weekdayLabel } from "../../../utils/format";
import {
  loadAgents,
  loadBranches,
  loadLoanOfficers,
  loadStores,
} from "../../../utils/options";
import { canSignConfirm } from "../../../utils/order";
import { errorMessage, request } from "../../../utils/request";
import {
  buildContextLine,
  buildPolicyView,
  initialSignForm,
  loanTotalText,
  supervisionEcho,
} from "./helpers";
import { refreshOrderNoSuggestion } from "./order-no-actions";
import type { SignPageContext } from "./page-context";
import { mergeSelected } from "./pickers";
import { schedulePolicyResolve } from "./policy-actions";
import type { Order } from "./types";

const IDLE_POLICY = { status: "idle", data: null, message: "请先选择银行和金额" } as const;

export async function loadSignOrder(page: SignPageContext): Promise<void> {
  if (!page.data.orderKey) {
    page.setData({ loading: false, loadError: "缺少订单参数，请从订单详情进入。" });
    return;
  }
  page.setData({ loading: true, loadError: "", blocked: false });
  try {
    const user = await ensureSession();
    if (!hasPermission(user, "order.case.update")) {
      page.setData({
        loading: false,
        blocked: true,
        blockMessage: "仅具备跟单办理权限的人员可以做签单确认。",
      });
      return;
    }
    const results = await Promise.allSettled([
      request<Order>(`/orders/${encodeURIComponent(page.data.orderKey)}?scope=ops`),
      loadStores(),
      loadBranches(),
    ]);
    const orderResult = results[0];
    if (orderResult.status === "rejected") {
      throw orderResult.reason;
    }
    const order = orderResult.value;
    const stores = results[1].status === "fulfilled" ? results[1].value : [];
    const branches = results[2].status === "fulfilled" ? results[2].value : [];
    if (!canSignConfirm(order)) {
      page.setData({
        loading: false,
        order,
        blocked: true,
        blockMessage: "这单当前不是待签单状态，不能做签单确认。",
      });
      return;
    }
    const form = initialSignForm(order);
    // 报单合同价为空或 <=0 时无兜底值，签单确认必须以「必填」呈现。
    const orderContractAmount = Number(order.contract_amount ?? 0);
    const contractRequired = !Number.isFinite(orderContractAmount) || orderContractAmount <= 0;
    const optionResults = await Promise.allSettled([
      loadAgents(form.storeId),
      loadLoanOfficers(form.bankBranchId),
    ]);
    const agents = optionResults[0].status === "fulfilled" ? optionResults[0].value : [];
    const officers = optionResults[1].status === "fulfilled" ? optionResults[1].value : [];
    page.setData(
      {
        loading: false,
        order,
        form,
        stores: mergeSelected(stores, form.storeId, form.storeName),
        branches: mergeSelected(branches, form.bankBranchId, form.bankName),
        agents: mergeSelected(agents, form.agentId, form.agentName),
        officers: mergeSelected(officers, form.officerId, form.officerName, form.officerPhone),
        customerNameMasked: displayName(order.customer_name),
        ctxLine: buildContextLine(order),
        signWeekday: weekdayLabel(form.signDate),
        loanTotalText: loanTotalText(form),
        supervisionEcho: supervisionEcho(form),
        contractRequired,
        policyState: { ...IDLE_POLICY },
        policyView: buildPolicyView(IDLE_POLICY, form),
      },
      () => {
        schedulePolicyResolve(page);
        void refreshOrderNoSuggestion(page);
      },
    );
  } catch (error) {
    page.setData({ loading: false, loadError: errorMessage(error) });
  }
}
