import type { components } from "../../../../types/api";
import { ensureSession, type LoginUser } from "../../../utils/auth";
import { formatDate, formatRate, formatWan, formatYuan } from "../../../utils/format";
import { resolvePhaseState } from "../../../utils/order";
import { errorMessage, request } from "../../../utils/request";

/** 商户账本列表（032 §5.8）：后端聚合接口，避免前端逐单 N+1 读账本。 */

type LedgerItem = components["schemas"]["MerchantLedgerListItem"];
type LedgerListResponse = components["schemas"]["MerchantLedgerListResponse"];

interface LedgerCard {
  id: number;
  orderNo: string;
  name: string;
  storeLine: string;
  pillText: string;
  pillTone: string;
  pointsText: string;
  stageText: string;
  specialText: string;
  adjustText: string;
  payable: string;
  paid: string;
  unpaid: string;
  footText: string;
}

interface Summary {
  payable: number;
  paid: number;
  unpaid: number;
  payableText: string;
  paidText: string;
  unpaidText: string;
  count: number;
  paidOff: number;
  partial: number;
  unpaidCount: number;
  avg: string;
}

const PAGE_SIZE = 20;

function emptySummary(): Summary {
  return {
    payable: 0,
    paid: 0,
    unpaid: 0,
    payableText: "0",
    paidText: "0",
    unpaidText: "0",
    count: 0,
    paidOff: 0,
    partial: 0,
    unpaidCount: 0,
    avg: "—",
  };
}

function buildCard(item: LedgerItem): LedgerCard {
  const ledger = item.ledger;
  const payable = Number(ledger.payable);
  const base =
    payable -
    (ledger.stage_enabled ? Number(ledger.stage_amount) : 0) -
    (ledger.special_enabled ? Number(ledger.special_amount) : 0) -
    (ledger.adjust_direction === "increase" ? Number(ledger.adjust_amount) : 0) +
    (ledger.adjust_direction === "decrease" ? Number(ledger.adjust_amount) : 0);
  const adjust =
    ledger.adjust_direction === "none" || Number(ledger.adjust_amount) === 0
      ? "手动调整 0"
      : `手动调整 ${ledger.adjust_direction === "increase" ? "+" : "-"}${formatYuan(
          ledger.adjust_amount,
        )}`;
  const phase = resolvePhaseState(
    item.stage,
    item.approval_result,
    item.business_confirm,
    null,
    "sales",
  );
  let footText = `${phase.label} · 账本已记录`;
  if (
    item.stage === "approval" &&
    item.approval_result === "approved" &&
    item.business_confirm === "pending"
  ) {
    footText = `${formatDate(item.approval_date)} 审批通过 · 待业务确认`;
  } else if (item.stage === "disbursed" || item.stage === "done") {
    footText = `${formatDate(item.disbursement_date)} 已放款到账`;
  } else if (item.stage === "dispatch") {
    footText = "待派单 · 账本已记录";
  }
  return {
    id: item.order_id,
    orderNo: item.order_no || "还没编号",
    name: item.customer_name || "—",
    storeLine: `${item.store_name || "—"} · ${item.bank_short_name || "—"}${
      item.loan_method || ""
    } · 商贷 ${
      item.loan_method === "公积金"
        ? "—"
        : `${formatWan(item.commercial_loan_amount)} 万`
    }`,
    pillText: ledger.payment_status,
    pillTone:
      ledger.payment_status === "已付清"
        ? "green"
        : ledger.payment_status === "部分支付"
          ? "amber"
          : "red",
    pointsText: `点数 ${formatRate(ledger.points_rate)}‰（基础 ${formatYuan(base)} 元）`,
    stageText: ledger.stage_enabled
      ? `阶段 +${formatYuan(ledger.stage_amount)} 元`
      : "阶段 不享受",
    specialText: ledger.special_enabled
      ? `特别 +${formatYuan(ledger.special_amount)} 元`
      : "特别 不享受",
    adjustText: adjust,
    payable: formatYuan(payable),
    paid: formatYuan(ledger.paid),
    unpaid: formatYuan(ledger.unpaid),
    footText,
  };
}

function buildSummary(response: LedgerListResponse): Summary {
  const summary = emptySummary();
  summary.payable = Number(response.summary.payable);
  summary.paid = Number(response.summary.paid);
  summary.unpaid = Number(response.summary.unpaid);
  summary.count = response.summary.count;
  summary.paidOff = response.summary.paid_count;
  summary.partial = response.summary.partial_count;
  summary.unpaidCount = response.summary.unpaid_count;
  summary.payableText = formatYuan(summary.payable);
  summary.paidText = formatYuan(summary.paid);
  summary.unpaidText = formatYuan(summary.unpaid);
  summary.avg = summary.count > 0 ? formatYuan(summary.payable / summary.count) : "—";
  return summary;
}

Page({
  data: {
    loading: true,
    error: "",
    user: null as LoginUser | null,
    summary: emptySummary(),
    cards: [] as LedgerCard[],
    total: 0,
    page: 1,
    finished: false,
    loadingMore: false,
  },

  onShow() {
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (!this.data.finished && !this.data.loading && !this.data.loadingMore) {
      void this.loadPage(this.data.page + 1);
    }
  },

  async loadData() {
    this.setData({ loading: true, error: "", page: 1, finished: false });
    try {
      const user = await ensureSession();
      const response = await request<LedgerListResponse>(
        `/orders/merchant-ledgers?page=1&page_size=${PAGE_SIZE}`,
      );
      this.setData({
        user,
        summary: buildSummary(response),
        cards: response.items.map(buildCard),
        total: response.total,
        page: response.page,
        finished: response.items.length >= response.total,
        loading: false,
      });
    } catch (error) {
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  async loadPage(page: number) {
    this.setData({ loadingMore: true });
    try {
      const response = await request<LedgerListResponse>(
        `/orders/merchant-ledgers?page=${page}&page_size=${PAGE_SIZE}`,
      );
      const cards = this.data.cards.concat(response.items.map(buildCard));
      this.setData({
        cards,
        total: response.total,
        page: response.page,
        summary: buildSummary(response),
        finished: cards.length >= response.total,
        loadingMore: false,
      });
    } catch (error) {
      this.setData({ loadingMore: false });
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  onSwitchMyLedger() {
    wx.reLaunch({ url: "/pages/profile/index" });
  },

  onCardTap(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset as { id?: number };
    if (id) {
      wx.navigateTo({ url: `/pages/order/detail/index?id=${id}&mode=sales&tab=ledger` });
    }
  },

  onRetry() {
    this.loadData();
  },
});
