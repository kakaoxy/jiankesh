import type { components } from "../../../types/api";
import {
  canAccessOpsWorkbench,
  canAccessSalesWorkbench,
  ensureSession,
  getCachedUser,
  setWorkbench,
  type LoginUser,
} from "../../utils/auth";
import { formatWan, greeting, todayISO, weekdayLabel } from "../../utils/format";
import { salesPhaseFilters, type Order } from "../../utils/order";
import { errorMessage } from "../../utils/request";
import { request } from "../../utils/request";

type OrderStats = components["schemas"]["OrderStatsResponse"] & {
  sales_total?: number;
  sales_month_count?: number;
  sales_month_commercial?: string;
  missing_materials?: number;
};

interface QuickEntry {
  key: string;
  icon: string;
  label: string;
  desc: string;
}

const QUICK_ENTRIES: QuickEntry[] = [
  { key: "new", icon: "＋", label: "新建报单", desc: "预约签单" },
  { key: "confirm", icon: "确", label: "订单确认", desc: "银行批了多少" },
  { key: "transfer", icon: "材", label: "过户材料", desc: "已经放款的单" },
  { key: "orders", icon: "单", label: "我的单子", desc: "看进度和资料" },
];

/** 筛选请求序号：仅最后一次 loadData 可写入页面，避免慢响应覆盖新筛选。 */
let loadSeq = 0;

Page({
  data: {
    loading: true,
    error: "",
    user: null as LoginUser | null,
    greetingText: "",
    dateLabel: "",
    isDoubleRole: false,
    activeStage: "all",
    activeChip: "all",
    stageFilters: salesPhaseFilters(),
    heroPendingCount: 0,
    heroMissingCount: 0,
    heroTodoTotal: 0,
    pendingCount: 0,
    missingCount: 0,
    todoTotal: 0,
    statsTotal: 0,
    statsMonthCount: 0,
    statsMonthCommercial: "—",
    orders: [] as Order[],
    listTotal: 0,
    quickEntries: QUICK_ENTRIES,
  },

  onLoad() {
    const today = todayISO();
    this.setData({
      dateLabel: `${today.slice(0, 4)}年${today.slice(5, 7)}月${today.slice(8, 10)}日 · ${weekdayLabel(today)}`,
    });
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
    const seq = ++loadSeq;
    this.setData({ loading: true, error: "" });
    try {
      const user = getCachedUser() || (await ensureSession());
      if (seq !== loadSeq) {
        return;
      }
      if (!canAccessSalesWorkbench(user)) {
        wx.reLaunch({ url: "/pages/policy/index" });
        return;
      }
      const filter = this.buildQuery();
      const [stats, list, scopedStats] = await Promise.all([
        request<OrderStats>("/orders/stats?scope=sales"),
        request<components["schemas"]["OrderListResponse"]>(
          `/orders?scope=sales&page=1&page_size=100${filter.phaseQuery}${filter.todoQuery}`,
        ),
        filter.phaseQuery
          ? request<OrderStats>(`/orders/stats?scope=sales${filter.phaseQuery}`)
          : Promise.resolve(null),
      ]);
      if (seq !== loadSeq) {
        return;
      }
      const pending = stats.pending_confirm;
      const missing = stats.missing_materials ?? 0;
      const chipStats = scopedStats ?? stats;
      const stageScoped = Boolean(filter.phaseQuery);
      this.setData({
        user,
        greetingText: `${greeting()}，${user.name}`,
        isDoubleRole: canAccessOpsWorkbench(user),
        heroPendingCount: pending,
        heroMissingCount: missing,
        heroTodoTotal: stats.todo_count,
        pendingCount: chipStats.pending_confirm,
        missingCount: chipStats.missing_materials ?? 0,
        todoTotal: stageScoped ? chipStats.total : chipStats.todo_count,
        statsTotal: stats.sales_total ?? stats.total,
        statsMonthCount: stats.sales_month_count ?? stats.signed_count_30d ?? 0,
        statsMonthCommercial: formatWan(stats.sales_month_commercial ?? stats.signed_amount_30d ?? "0"),
        orders: list.items.slice(0, 2),
        listTotal: list.total,
        loading: false,
      });
    } catch (error) {
      if (seq !== loadSeq) {
        return;
      }
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  buildQuery(): { phaseQuery: string; todoQuery: string } {
    const stage = this.data.stageFilters.find((item) => item.key === this.data.activeStage);
    const phaseQuery = stage && stage.phase ? `&phase=${stage.phase}` : "";
    let todoQuery = "";
    if (this.data.activeChip === "all") {
      // 阶段为“全部”时是「全部待办」；选定阶段后成为「全部订单」，只按阶段筛，
      // 否则报单/派单/已完结等阶段恒为空，阶段筛选形同虚设。
      todoQuery = phaseQuery ? "" : "&todo=1";
    } else if (this.data.activeChip === "confirm") {
      todoQuery = "&needs_confirm=1";
    } else if (this.data.activeChip === "materials") {
      todoQuery = "&materials_missing=1";
    }
    return { phaseQuery, todoQuery };
  },

  onStageTap(event: WechatMiniprogram.TouchEvent) {
    const { key } = event.currentTarget.dataset as { key?: string };
    if (!key || key === this.data.activeStage) {
      return;
    }
    this.setData({ activeStage: key }, () => this.loadData());
  },

  onChipTap(event: WechatMiniprogram.TouchEvent) {
    const { key } = event.currentTarget.dataset as { key?: string };
    if (!key || key === this.data.activeChip) {
      return;
    }
    this.setData({ activeChip: key }, () => this.loadData());
  },

  onQuickEntry(event: WechatMiniprogram.TouchEvent) {
    const { key } = event.currentTarget.dataset as { key?: string };
    if (key === "new") {
      wx.navigateTo({ url: "/pages/order/new/index" });
      return;
    }
    if (key === "confirm") {
      wx.navigateTo({ url: "/pages/orders/index?needs_confirm=1&from=sales" });
      return;
    }
    if (key === "transfer") {
      wx.navigateTo({ url: "/pages/orders/index?phase=disbursed&materials=1&from=sales" });
      return;
    }
    wx.navigateTo({ url: "/pages/orders/index?from=sales" });
  },

  onOrderTap(event: WechatMiniprogram.CustomEvent<{ id: number }>) {
    const id = event.detail.id;
    if (id) {
      wx.navigateTo({ url: `/pages/order/detail/index?id=${id}&mode=sales` });
    }
  },

  onGoOrders() {
    wx.navigateTo({ url: "/pages/orders/index?from=sales" });
  },

  onGoTodo() {
    wx.navigateTo({ url: "/pages/orders/index?todo=1&from=sales" });
  },

  onEmptyAction() {
    if (
      this.data.activeStage === "all" &&
      this.data.activeChip === "all" &&
      this.data.statsTotal === 0
    ) {
      wx.navigateTo({ url: "/pages/order/new/index" });
      return;
    }
    this.onGoOrders();
  },

  onSwitchWorkbench() {
    setWorkbench("ops");
    wx.switchTab({ url: "/pages/ops/index/index" });
  },
});
