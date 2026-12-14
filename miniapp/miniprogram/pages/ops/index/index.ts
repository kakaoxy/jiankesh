import type { components } from "../../../../types/api";
import {
  canAccessOpsWorkbench,
  canAccessSalesWorkbench,
  ensureSession,
  getCachedUser,
  isAdmin,
  setWorkbench,
  type LoginUser,
} from "../../../utils/auth";
import {
  displayName,
  formatDate,
  formatWan,
  greeting,
  relativeDateTime,
  todayISO,
  weekdayLabel,
} from "../../../utils/format";
import type { Order } from "../../../utils/order";
import { errorMessage, request } from "../../../utils/request";

type OrderListResponse = components["schemas"]["OrderListResponse"];
/** 后端 032 新增字段：生成类型尚未同步（MP-01），phase 参数并行开发中，先按本地窄类型消费。 */
type OrderStatsResponse = components["schemas"]["OrderStatsResponse"] & {
  phase_counts?: Record<string, number>;
};

type StatKey = "dispatch" | "sign" | "update" | "disburse";

interface StatDefinition {
  key: StatKey;
  label: string;
  /** 后端 §4.7 阶段键（phase 查询参）。 */
  phase: string;
  action: string;
  tone: string;
}

interface StatItem extends StatDefinition {
  count: number;
}

interface TaskView {
  id: number;
  topLeft: string;
  hasClock: boolean;
  pillText: string;
  pillClass: string;
  nameLine: string;
  metaLine: string;
  amountValue: string;
  footerLeft: string;
  actionText: string;
}

const STAT_DEFINITIONS: StatDefinition[] = [
  { key: "dispatch", label: "等派单", phase: "dispatch", action: "去派单", tone: "amber" },
  { key: "sign", label: "等签单", phase: "sign", action: "去签单", tone: "orange" },
  { key: "update", label: "等更新", phase: "approval_unapproved", action: "去更新", tone: "blue" },
  { key: "disburse", label: "等放款", phase: "pending_disbursement", action: "去登记", tone: "plum" },
];

/** 派单成功回首页时写入的筛选（与 pages/order/dispatch 约定，switchTab 无法带参）。 */
const PENDING_FILTER_KEY = "ops_home_filter";

function clockText(value: string | null | undefined): string {
  return value ? value.slice(0, 5) : "";
}

/** 当前订单归入哪一个跟单待办分类；非四类（已放款/完结/取消/等业务确认）返回 null。 */
function resolveTaskKey(order: Order): StatKey | null {
  if (order.stage === "dispatch") {
    return "dispatch";
  }
  if (order.stage === "sign") {
    return "sign";
  }
  if (order.stage === "approval") {
    if (order.approval_result !== "approved") {
      return "update";
    }
    if (order.business_confirm === "confirmed") {
      return "disburse";
    }
  }
  return null;
}

function buildTaskView(order: Order): TaskView {
  const taskKey = resolveTaskKey(order) as StatKey;
  const definition = STAT_DEFINITIONS.find((item) => item.key === taskKey) as StatDefinition;
  const signed = Boolean(order.order_no);
  const name = displayName(order.customer_name);
  let nameLine = name;
  if (order.loan_method === "组合贷") {
    nameLine += ` · 组合贷${order.fund_loan_amount ? ` · 公积金 ${formatWan(order.fund_loan_amount)} 万` : ""}`;
  } else if (order.loan_method === "公积金") {
    nameLine += ` · 公积金${order.fund_loan_amount ? ` ${formatWan(order.fund_loan_amount)} 万` : ""}`;
  } else {
    nameLine += " · 纯商贷";
  }

  let metaLine = "";
  if (!signed) {
    metaLine = [order.store_name || "", order.appointment_address ? `签单地址 ${order.appointment_address}` : ""]
      .filter(Boolean)
      .join(" · ");
  } else if (taskKey === "disburse") {
    metaLine = [
      `签单 ${formatDate(order.sign_date)}`,
      `审批通过 ${formatDate(order.approval_date)}`,
      order.disbursement_condition || "",
    ]
      .filter(Boolean)
      .join(" · ");
  } else {
    metaLine = [
      `签单 ${formatDate(order.sign_date)}`,
      order.bank_full_name || order.bank_branch_name || "",
      order.officer_name || "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  let footerLeft = "";
  if (taskKey === "dispatch" || taskKey === "sign") {
    footerLeft = `报单 ${formatDate(order.created_at)} · 报单人 ${order.sales_name || "—"} · 意向${order.intention_bank_short || "—"}`;
  } else if (taskKey === "update") {
    footerLeft = `报单人 ${order.sales_name || "—"} · 等待登记批复日期与金额`;
  } else {
    footerLeft = `报单人 ${order.sales_name || "—"} · 业务确认已通过，等待银行放款`;
  }

  const amountValue =
    order.loan_method === "公积金"
      ? "—"
      : formatWan(order.commercial_loan_amount ?? order.loan_amount);

  return {
    id: order.id,
    topLeft: signed
      ? order.order_no || ""
      : relativeDateTime(order.appointment_date, clockText(order.appointment_time)),
    hasClock: !signed,
    pillText: definition.label,
    pillClass: `pill pill-${definition.tone}`,
    nameLine,
    metaLine,
    amountValue,
    footerLeft,
    actionText: definition.action,
  };
}

Page({
  data: {
    loading: true,
    error: "",
    user: null as LoginUser | null,
    greetingText: "",
    dateLabel: "",
    isDoubleRole: false,
    isAdminUser: false,
    statItems: STAT_DEFINITIONS.map((item) => ({ ...item, count: 0 })) as StatItem[],
    activeStat: "" as StatKey | "",
    queueHint: "先派单，按时间排",
    tasks: [] as TaskView[],
  },

  onLoad() {
    const today = todayISO();
    const cached = getCachedUser();
    this.setData({
      dateLabel: `${today.slice(0, 4)}年${today.slice(5, 7)}月${today.slice(8, 10)}日 · ${weekdayLabel(today)}`,
      ...(cached
        ? {
            user: cached,
            greetingText: `${greeting()}，${cached.name}`,
            isDoubleRole: canAccessSalesWorkbench(cached),
            isAdminUser: isAdmin(cached),
          }
        : {}),
    });
  },

  onShow() {
    // 进入跟单首页即视为当前工作台为跟单（自定义 TabBar 按工作台渲染，§4.3）。
    setWorkbench("ops");
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar && typeof (tabBar as unknown as { refresh?: () => void }).refresh === "function") {
      (tabBar as unknown as { refresh: () => void }).refresh();
    }
    const pendingFilter = wx.getStorageSync<string>(PENDING_FILTER_KEY);
    if (pendingFilter && STAT_DEFINITIONS.some((item) => item.key === pendingFilter)) {
      wx.removeStorageSync(PENDING_FILTER_KEY);
      this.setData({
        activeStat: pendingFilter as StatKey,
        queueHint: this.queueHintOf(pendingFilter as StatKey),
      });
    }
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  async loadData() {
    this.setData({ loading: true, error: "" });
    try {
      const user = await ensureSession();
      if (!canAccessOpsWorkbench(user)) {
        wx.reLaunch({
          url: canAccessSalesWorkbench(user) ? "/pages/index/index" : "/pages/policy/index",
        });
        return;
      }
      const listRequests = this.data.activeStat
        ? [request<OrderListResponse>(this.buildListPath())]
        : STAT_DEFINITIONS.map((definition) =>
            request<OrderListResponse>(`/orders?page=1&page_size=2&phase=${definition.phase}`),
          );
      const responses = await Promise.all([
        request<OrderStatsResponse>("/orders/stats"),
        ...listRequests,
      ]);
      const stats = responses[0] as OrderStatsResponse;
      const lists = responses.slice(1) as OrderListResponse[];
      const phaseTotals: Record<string, number> = {};
      if (!this.data.activeStat) {
        STAT_DEFINITIONS.forEach((definition, index) => {
          phaseTotals[definition.phase] = lists[index] ? lists[index].total : 0;
        });
      }
      const items = this.data.activeStat
        ? lists[0].items
        : lists.reduce<Order[]>((all, list) => all.concat(list.items), []);
      this.setData({
        user,
        greetingText: `${greeting()}，${user.name}`,
        isDoubleRole: canAccessSalesWorkbench(user),
        isAdminUser: isAdmin(user),
        statItems: this.buildStatItems(stats, phaseTotals),
        tasks: this.filterTasks(items).map(buildTaskView),
        loading: false,
      });
    } catch (error) {
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  buildListPath(): string {
    const params = ["page=1", "page_size=10"];
    if (this.data.activeStat) {
      const definition = STAT_DEFINITIONS.find((item) => item.key === this.data.activeStat);
      if (definition) {
        // phase 由后端并行补参（§5.2/D24）；类型未生成前以字符串传递。
        params.push(`phase=${definition.phase}`);
      }
    }
    return `/orders?${params.join("&")}`;
  },

  buildStatItems(stats: OrderStatsResponse, phaseTotals: Record<string, number>): StatItem[] {
    const counts = stats.phase_counts || {};
    // phase_counts 缺失时以四个 phase 列表的 total 兜底（与统计同接口口径）。
    const fallback: Record<StatKey, number> = {
      dispatch: stats.dispatch,
      sign: stats.sign,
      update: stats.approval,
      disburse: 0,
    };
    return STAT_DEFINITIONS.map((item) => ({
      ...item,
      count: counts[item.phase] ?? phaseTotals[item.phase] ?? fallback[item.key] ?? 0,
    }));
  },

  filterTasks(items: Order[]): Order[] {
    const active = this.data.activeStat;
    if (!active) {
      return items.filter((order) => resolveTaskKey(order) !== null);
    }
    return items.filter((order) => resolveTaskKey(order) === active);
  },

  queueHintOf(key: StatKey): string {
    const definition = STAT_DEFINITIONS.find((item) => item.key === key);
    return definition ? `只看${definition.label} · 按时间排` : "先派单，按时间排";
  },

  onStatTap(event: WechatMiniprogram.TouchEvent) {
    const { key } = event.currentTarget.dataset as { key?: StatKey };
    if (!key) {
      return;
    }
    const activeStat = this.data.activeStat === key ? "" : key;
    this.setData(
      { activeStat, queueHint: activeStat ? this.queueHintOf(activeStat) : "先派单，按时间排" },
      () => this.loadData(),
    );
  },

  onTaskTap(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset as { id?: number };
    if (!id) {
      return;
    }
    wx.navigateTo({ url: `/pages/order/detail/index?id=${id}&mode=ops` });
  },

  onRetry() {
    this.loadData();
  },

  onSwitchWorkbench() {
    setWorkbench("sales");
    wx.switchTab({ url: "/pages/index/index" });
  },
});
