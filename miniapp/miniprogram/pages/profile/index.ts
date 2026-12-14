/**
 * 「我的」页（032 §5.8/§5.10/§5.11，038 合并账本）：
 * 跟单工作台只放账号与退出；报单工作台在页内切换「我的账本 / 商户账本」两段，不再跳页。
 */
import {
  canAccessSalesWorkbench,
  clearLoginSession,
  ensureSession,
  getWorkbench,
  setWorkbench,
  takeProfileLedgerTab,
  type LoginUser,
  type ProfileLedgerTab,
} from "../../utils/auth";
import { errorMessage, request } from "../../utils/request";
import {
  emptyMerchantSummary,
  loadMerchantLedger,
  type MerchantLedgerCard,
  type MerchantLedgerSummary,
} from "./merchant-ledger";
import {
  emptySalesSummary,
  loadSalesLedger,
  type SalesLedgerCard,
  type SalesLedgerSummary,
} from "./sales-ledger";

Page({
  data: {
    workbench: "sales" as "sales" | "ops",
    user: null as LoginUser | null,
    avatarChar: "",
    canSwitchSales: false,
    ledgerTab: "mine" as ProfileLedgerTab,
    // 我的账本（销售返佣）
    mineLoading: true,
    mineError: "",
    mineSummary: emptySalesSummary() as SalesLedgerSummary,
    mineCards: [] as SalesLedgerCard[],
    // 商户账本
    merchantLoading: true,
    merchantLoadingMore: false,
    merchantError: "",
    merchantSummary: emptyMerchantSummary() as MerchantLedgerSummary,
    merchantCards: [] as MerchantLedgerCard[],
    merchantPage: 1,
    merchantFinished: false,
    /** 重置装载的序号：切段/下拉刷新会自增，在途的旧响应据此丢弃。 */
    merchantSeq: 0,
    settleShow: false,
    settleTarget: null as SalesLedgerCard | null,
    settling: false,
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar && typeof (tabBar as unknown as { refresh?: () => void }).refresh === "function") {
      (tabBar as unknown as { refresh: () => void }).refresh();
    }
    void this.loadProfile();
  },

  onPullDownRefresh() {
    this.loadActiveTab().finally(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (
      this.data.ledgerTab === "merchant" &&
      !this.data.merchantFinished &&
      !this.data.merchantLoading &&
      !this.data.merchantLoadingMore
    ) {
      void this.loadMerchant(false);
    }
  },

  async loadProfile() {
    // 先取后清：即便本次会话校验失败，也不会把分段目标留到下一次进入「我的」。
    const pendingTab = takeProfileLedgerTab();
    try {
      const user = await ensureSession();
      const workbench = getWorkbench();
      this.setData({
        user,
        avatarChar: user.name ? user.name.slice(0, 1) : "",
        workbench,
        canSwitchSales: workbench === "ops" && canAccessSalesWorkbench(user),
        ...(workbench === "sales" && pendingTab ? { ledgerTab: pendingTab } : {}),
      });
      if (workbench === "ops") {
        this.setData({ mineLoading: false, merchantLoading: false });
        return;
      }
      await this.loadActiveTab();
    } catch (error) {
      this.setData({
        mineLoading: false,
        merchantLoading: false,
        mineError: this.data.ledgerTab === "mine" ? errorMessage(error) : this.data.mineError,
        merchantError:
          this.data.ledgerTab === "merchant" ? errorMessage(error) : this.data.merchantError,
      });
    }
  },

  async loadActiveTab(): Promise<void> {
    if (this.data.workbench === "ops") {
      return;
    }
    if (this.data.ledgerTab === "merchant") {
      await this.loadMerchant(true);
      return;
    }
    await this.loadMine();
  },

  async loadMine(): Promise<void> {
    this.setData({ mineLoading: true, mineError: "" });
    try {
      const { summary, cards } = await loadSalesLedger();
      this.setData({ mineSummary: summary, mineCards: cards, mineLoading: false });
    } catch (error) {
      this.setData({ mineLoading: false, mineError: errorMessage(error) });
    }
  },

  async loadMerchant(reset: boolean): Promise<void> {
    if (reset) {
      // 重置会作废在途的加载更多响应，避免旧页数据追加到新列表上。
      const seq = this.data.merchantSeq + 1;
      this.setData({
        merchantSeq: seq,
        merchantLoading: true,
        merchantLoadingMore: false,
        merchantError: "",
      });
      try {
        const result = await loadMerchantLedger(1);
        if (this.data.merchantSeq !== seq) {
          return;
        }
        this.setData({
          merchantSummary: result.summary,
          merchantCards: result.cards,
          merchantPage: result.page,
          merchantFinished: result.cards.length >= result.total,
          merchantLoading: false,
        });
      } catch (error) {
        if (this.data.merchantSeq !== seq) {
          return;
        }
        this.setData({ merchantLoading: false, merchantError: errorMessage(error) });
      }
      return;
    }
    // 首屏未成功或还没有数据时不允许续翻，否则会把第 2 页直接写进空列表。
    if (this.data.merchantError || this.data.merchantCards.length === 0) {
      return;
    }
    const seq = this.data.merchantSeq;
    this.setData({ merchantLoadingMore: true });
    try {
      const result = await loadMerchantLedger(this.data.merchantPage + 1);
      if (this.data.merchantSeq !== seq) {
        return;
      }
      const cards = this.data.merchantCards.concat(result.cards);
      this.setData({
        merchantCards: cards,
        merchantSummary: result.summary,
        merchantPage: result.page,
        merchantFinished: cards.length >= result.total,
        merchantLoadingMore: false,
      });
    } catch (error) {
      if (this.data.merchantSeq !== seq) {
        return;
      }
      this.setData({ merchantLoadingMore: false });
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  onSwitchLedgerTab(event: WechatMiniprogram.TouchEvent) {
    const { tab } = event.currentTarget.dataset as { tab?: ProfileLedgerTab };
    if (!tab || tab === this.data.ledgerTab) {
      return;
    }
    this.setData({ ledgerTab: tab });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    void this.loadActiveTab();
  },

  onRetryMine() {
    void this.loadMine();
  },

  onRetryMerchant() {
    void this.loadMerchant(true);
  },

  onMineCardTap(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset as { id?: number };
    if (id) {
      wx.navigateTo({ url: `/pages/order/detail/index?id=${id}&mode=sales` });
    }
  },

  onMerchantCardTap(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset as { id?: number };
    if (id) {
      wx.navigateTo({ url: `/pages/order/detail/index?id=${id}&mode=sales&tab=ledger` });
    }
  },

  onSettleTap(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset as { id?: number };
    const target = this.data.mineCards.find((card) => card.id === id) || null;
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
      await this.loadMine();
    } catch (error) {
      this.setData({ settling: false });
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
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
