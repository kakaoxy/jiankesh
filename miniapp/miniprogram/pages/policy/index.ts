import {
  canAccessOpsWorkbench,
  canAccessSalesWorkbench,
  ensureSession,
  getCachedUser,
} from "../../utils/auth";
import { formatRate } from "../../utils/format";
import type { components } from "../../../types/api";
import { errorMessage, request } from "../../utils/request";

type PolicyViewItem = components["schemas"]["BankPolicyViewItem"];

interface PolicyCard extends PolicyViewItem {
  key: string;
  ratePub: string;
  ratePri: string;
  rateSub: string;
  stageText: string;
  stageNote: string;
  specialText: string;
  specialNote: string;
}

function policyText(policy: components["schemas"]["PolicyStageView"] | undefined): { value: string; note: string } {
  if (!policy || policy.value === null || policy.value === undefined) {
    return { value: "未提供", note: "条件：—" };
  }
  const text = policy.mode === "ratio" ? `${formatRate(policy.value)}‰` : `${formatRate(policy.value)} 元/单`;
  return { value: text, note: `条件：${policy.note || "—"}` };
}

Page({
  data: {
    loading: true,
    error: "",
    cards: [] as PolicyCard[],
    total: 0,
    pcOnly: false,
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar && typeof (tabBar as unknown as { refresh?: () => void }).refresh === "function") {
      (tabBar as unknown as { refresh: () => void }).refresh();
    }
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  async loadData() {
    this.setData({ loading: true, error: "" });
    try {
      await ensureSession();
      const user = getCachedUser();
      const pcOnly = !canAccessSalesWorkbench(user) && !canAccessOpsWorkbench(user);
      const response = await request<PolicyViewItem[]>("/banks/policy-view");
      const cards = response.map((item) => {
        const stage = policyText(item.stage);
        const special = policyText(item.special);
        return {
          ...item,
          key: `${item.bank_short_name}-${item.branch_label}-${item.version_no}`,
          ratePub: item.pub_rate === null ? "—" : formatRate(item.pub_rate),
          ratePri: item.pri_rate === null ? "—" : formatRate(item.pri_rate),
          rateSub: item.sub_rate === null ? "—" : formatRate(item.sub_rate),
          stageText: stage.value,
          stageNote: stage.note,
          specialText: special.value,
          specialNote: special.note,
        };
      });
      this.setData({ cards, total: cards.length, pcOnly, loading: false });
    } catch (error) {
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  onRetry() {
    this.loadData();
  },
});
