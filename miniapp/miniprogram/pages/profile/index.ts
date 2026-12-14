import {
  canAccessSalesWorkbench,
  clearLoginSession,
  ensureSession,
  getWorkbench,
  setWorkbench,
  type LoginUser,
} from "../../utils/auth";
import { formatDate, formatRate, formatWan, formatYuan } from "../../utils/format";
import { type Order } from "../../utils/order";
import { errorMessage, request } from "../../utils/request";

type OrderWithSettlement = Order;

interface LedgerCard {
  id: number;
  orderNo: string;
  name: string;
  storeLine: string;
  tags: { text: string; tone: string }[];
  total: string;
  settled: string;
  pending: string;
  status: string;
  statusTone: "green" | "amber" | "grey";
  footLeft: string;
  canSettle: boolean;
  rawAmount: number;
}

interface Summary {
  total: number;
  settled: number;
  pending: number;
  totalText: string;
  settledText: string;
  pendingText: string;
  count: number;
  settledCount: number;
  pendingPaymentCount: number;
  pendingSettleCount: number;
  avg: string;
}

function sumAmount(rows: OrderWithSettlement[]): number {
  return rows.reduce((acc, row) => acc + Number(row.sales_policy_amount || 0), 0);
}

function buildTags(order: OrderWithSettlement): { text: string; tone: string }[] {
  const tags: { text: string; tone: string }[] = [];
  if (order.sales_policy_side === "pub") {
    tags.push({ text: "对公", tone: "tag-purple" });
  } else if (order.sales_policy_side === "pri") {
    tags.push({ text: "对私", tone: "tag-blue" });
  }
  if (order.sales_pub_subsidy) {
    tags.push({ text: `对公补贴 ${formatRate(order.sales_pub_subsidy_rate)}‰`, tone: "tag-green" });
  }
  if (order.sales_stage_value !== null && order.sales_stage_value !== undefined) {
    const mode = order.sales_stage_mode === "ratio" ? "‰" : "元";
    tags.push({ text: `阶段 ${formatRate(order.sales_stage_value)}${mode}`, tone: "tag-green" });
  } else {
    tags.push({ text: "阶段 不享受", tone: "tag-grey" });
  }
  if (order.sales_special_value !== null && order.sales_special_value !== undefined) {
    const mode = order.sales_special_mode === "ratio" ? "‰" : "元";
    tags.push({ text: `特别 ${formatRate(order.sales_special_value)}${mode}`, tone: "tag-green" });
  } else {
    tags.push({ text: "特别 不享受", tone: "tag-grey" });
  }
  if (tags.length === 0) {
    tags.push({ text: "政策待解析", tone: "tag-grey" });
  }
  return tags;
}

Page({
  data: {
    workbench: "sales" as "sales" | "ops",
    loading: true,
    error: "",
    user: null as LoginUser | null,
    avatarChar: "",
    summary: {
      total: 0,
      settled: 0,
      pending: 0,
      count: 0,
      settledCount: 0,
      pendingPaymentCount: 0,
      pendingSettleCount: 0,
      avg: "—",
      totalText: "0",
      settledText: "0",
      pendingText: "0",
    } as Summary,
    cards: [] as LedgerCard[],
    settleShow: false,
    settleTarget: null as LedgerCard | null,
    settling: false,
    canSwitchSales: false,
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
      const user = await ensureSession();
      const workbench = getWorkbench();
      this.setData({
        user,
        avatarChar: user.name ? user.name.slice(0, 1) : "",
        workbench,
        canSwitchSales: workbench === "ops" && canAccessSalesWorkbench(user),
      });
      if (workbench === "ops") {
        this.setData({ loading: false });
        return;
      }
      await this.loadLedger();
    } catch (error) {
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  async loadLedger() {
    const orders: OrderWithSettlement[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const response = await request<{ items: OrderWithSettlement[]; total: number }>(
        `/orders?scope=sales&page=${page}&page_size=100`,
      );
      orders.push(...response.items);
      if (response.items.length < 100 || orders.length >= response.total) {
        break;
      }
    }
    const signed = orders
      .filter((order) => order.sales_policy_amount !== null && order.sales_policy_amount !== undefined)
      .sort((left, right) => (right.sign_date || "").localeCompare(left.sign_date || ""));
    const summary: Summary = {
      total: 0,
      settled: 0,
      pending: 0,
      count: signed.length,
      settledCount: 0,
      pendingPaymentCount: 0,
      pendingSettleCount: 0,
      avg: "—",
      totalText: "0",
      settledText: "0",
      pendingText: "0",
    };
    const cards: LedgerCard[] = signed.map((order) => {
      const amount = Number(order.sales_policy_amount || 0);
      const settled = Boolean(order.personal_settled_at);
      const isDisbursed = order.stage === "disbursed" || order.stage === "done";
      const status = settled ? "已结算" : isDisbursed ? "待回款" : "待结算";
      const tone = settled ? "green" : isDisbursed ? "amber" : "grey";
      const sideText =
        order.sales_policy_side === "pub"
          ? "对公"
          : order.sales_policy_side === "pri"
            ? "对私"
            : "政策待解析";
      summary.total += amount;
      if (settled) {
        summary.settled += amount;
        summary.settledCount += 1;
      } else if (isDisbursed) {
        summary.pendingPaymentCount += 1;
      } else {
        summary.pendingSettleCount += 1;
      }
      return {
        id: order.id,
        orderNo: order.order_no || "还没编号",
        name: `${order.customer_name || "—"}`,
        storeLine: `${order.store_name || "—"} · ${order.bank_short_name || order.intention_bank_short || "—"}${order.loan_method || ""} · 商贷 ${formatWan(order.commercial_loan_amount)} 万`,
        tags: buildTags(order),
        total: formatYuan(amount),
        settled: settled ? formatYuan(amount) : "0",
        pending: settled ? "0" : formatYuan(amount),
        status,
        statusTone: tone,
        footLeft: `签单定的 · ${sideText}${settled ? " · 已到账" : isDisbursed ? " · 等回款" : ""}`,
        canSettle: !settled && isDisbursed,
        rawAmount: amount,
      };
    });
    summary.pending = summary.total - summary.settled;
    summary.totalText = formatYuan(summary.total);
    summary.settledText = formatYuan(summary.settled);
    summary.pendingText = formatYuan(summary.pending);
    summary.avg = summary.count > 0 ? formatYuan(summary.total / summary.count) : "—";
    // 汇总属性用于 Hero 展示，避免浮点直接参与后续提交（此处仅显示）。
    this.setData({ summary, cards, loading: false });
  },

  onCardTap(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset as { id?: number };
    if (id) {
      wx.navigateTo({ url: `/pages/order/detail/index?id=${id}&mode=sales` });
    }
  },

  onSettleTap(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset as { id?: number };
    const target = this.data.cards.find((card) => card.id === id) || null;
    if (!target) {
      return;
    }
    this.setData({ settleShow: true, settleTarget: target });
  },

  onSettleClose() {
    if (this.data.settling) {
      return;
    }
    this.setData({ settleShow: false, settleTarget: null });
  },

  async onSettleConfirm() {
    const target = this.data.settleTarget;
    if (!target || this.data.settling) {
      return;
    }
    this.setData({ settling: true });
    try {
      await request(`/orders/${target.id}/personal-settlement`, { method: "POST" });
      this.setData({ settleShow: false, settleTarget: null, settling: false });
      wx.showToast({ title: "记好了", icon: "none" });
      await this.loadLedger();
    } catch (error) {
      this.setData({ settling: false });
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  onSwitchLedger() {
    wx.navigateTo({ url: "/pages/ledger/merchant/index" });
  },

  onSwitchSales() {
    setWorkbench("sales");
    wx.switchTab({ url: "/pages/index/index" });
  },

  onLogout() {
    wx.showModal({
      title: "退出登录",
      content: "退出后需重新输入账号密码。",
      success(result) {
        if (!result.confirm) {
          return;
        }
        clearLoginSession();
        wx.reLaunch({ url: "/pages/login/index" });
      },
    });
  },
});
