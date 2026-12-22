/**
 * 「我的」页（032 §5.8/§5.10/§5.11，038 合并账本）：
 * 跟单工作台只放账号与退出；报单工作台在页内切换「我的账本 / 商户账本」两段，不再跳页。
 */
import {
  canAccessSalesWorkbench,
  ensureSession,
  getWorkbench,
  logout as logoutSession,
  setWorkbench,
  takeProfileLedgerTab,
  type LoginUser,
  type ProfileLedgerTab,
} from "../../utils/auth";
import { errorMessage, request } from "../../utils/request";
import { getWechatLoginCode } from "../../utils/session";
import {
  fetchBindQrcode,
  fetchWechatStatus,
  toReminderView,
  type WechatReminderView,
} from "../../utils/wechat";
import {
  bindWechatLogin as bindWechatLoginApi,
  fetchWechatLoginStatus,
  toWechatLoginView,
  unbindWechatLogin as unbindWechatLoginApi,
  type WechatLoginView,
} from "../../utils/wechat-login";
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

/** 042：扫码绑定轮询定时器（页面上只允许存在一个）。 */
let wechatPollTimer: number | null = null;

Page({
  data: {
    workbench: "sales" as "sales" | "ops",
    user: null as LoginUser | null,
    avatarChar: "",
    canSwitchSales: false,
    ledgerTab: "mine" as ProfileLedgerTab,
    // 我的账本（销售积分）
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
    // 微信提醒（042）：跟单人接收报单推送的绑定状态
    wechatTone: "off" as WechatReminderView["tone"],
    wechatStateText: "加载中",
    wechatNote: "",
    wechatActionText: "",
    wechatAction: "" as WechatReminderView["action"],
    wechatBusy: false,
    wechatQrShow: false,
    wechatQrUrl: "",
    // 微信快捷登录：登录过期后自动续期
    wechatLoginTone: "off" as WechatLoginView["tone"],
    wechatLoginStateText: "加载中",
    wechatLoginNote: "",
    wechatLoginActionText: "",
    wechatLoginAction: "" as WechatLoginView["action"],
    wechatLoginBusy: false,
    wechatLoginSeq: 0,
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar && typeof (tabBar as unknown as { refresh?: () => void }).refresh === "function") {
      (tabBar as unknown as { refresh: () => void }).refresh();
    }
    void this.loadProfile();
  },

  onHide() {
    // 离开页面时收掉扫码轮询（弹层下次进入重新点开）。
    this.stopWechatPoll();
  },

  onPullDownRefresh() {
    void this.loadProfile().finally(() => wx.stopPullDownRefresh());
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
      const loginStatus = this.loadWechatLogin();
      if (workbench === "ops") {
        this.setData({ mineLoading: false, merchantLoading: false });
        await Promise.all([this.loadWechat(), loginStatus]);
        return;
      }
      await Promise.all([this.loadActiveTab(), loginStatus]);
    } catch (error) {
      const message = errorMessage(error);
      this.setData({
        mineLoading: false,
        merchantLoading: false,
        ...(this.data.workbench === "sales" && this.data.ledgerTab === "mine"
          ? { mineError: message }
          : {}),
        ...(this.data.workbench === "sales" && this.data.ledgerTab === "merchant"
          ? { merchantError: message }
          : {}),
      });
      // 会话校验失败时快捷登录卡片也要落到自己的错误态，不能永久停在“加载中”。
      await this.loadWechatLogin();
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
    void this.loadProfile();
  },

  onRetryMerchant() {
    void this.loadProfile();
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

  /** 042：拉取服务号绑定与关注状态，只渲染 utils/wechat 给出的唯一文案口径。 */
  async loadWechat() {
    try {
      this.applyWechatView(toReminderView(await fetchWechatStatus()));
    } catch (error) {
      this.setData({
        wechatTone: "off",
        wechatStateText: "状态未知",
        wechatNote: errorMessage(error),
        wechatActionText: "",
        wechatAction: "",
      });
    }
  },

  applyWechatView(view: WechatReminderView) {
    this.setData({
      wechatTone: view.tone,
      wechatStateText: view.stateText,
      wechatNote: view.note,
      wechatActionText: view.actionText,
      wechatAction: view.action,
    });
  },

  /** 微信快捷登录绑定状态；与「微信提醒」是两套独立绑定。 */
  async loadWechatLogin() {
    const seq = this.data.wechatLoginSeq + 1;
    this.setData({ wechatLoginSeq: seq });
    try {
      const status = await fetchWechatLoginStatus();
      if (this.data.wechatLoginSeq !== seq || this.data.wechatLoginBusy) {
        return;
      }
      this.applyWechatLoginView(toWechatLoginView(status));
    } catch (error) {
      if (this.data.wechatLoginSeq !== seq || this.data.wechatLoginBusy) {
        return;
      }
      this.setData({
        wechatLoginTone: "off",
        wechatLoginStateText: "状态未知",
        wechatLoginNote: errorMessage(error),
        wechatLoginActionText: "",
        wechatLoginAction: "",
      });
    }
  },

  applyWechatLoginView(view: WechatLoginView) {
    this.setData({
      wechatLoginTone: view.tone,
      wechatLoginStateText: view.stateText,
      wechatLoginNote: view.note,
      wechatLoginActionText: view.actionText,
      wechatLoginAction: view.action,
    });
  },

  onWechatLoginAction() {
    if (this.data.wechatLoginBusy || !this.data.wechatLoginAction) {
      return;
    }
    if (this.data.wechatLoginAction === "bind") {
      void this.bindWechatLogin();
      return;
    }
    wx.showModal({
      title: "解除微信绑定",
      content: "解除后登录过期需重新输入账号密码。",
      success: (result) => {
        if (result.confirm) {
          void this.unbindWechatLogin();
        }
      },
    });
  },

  async bindWechatLogin() {
    if (this.data.wechatLoginBusy) {
      return;
    }
    this.setData({ wechatLoginBusy: true });
    try {
      // 先确保会话有效，再取一次性 code，避免绑定请求因 401 重试时 code 已过期。
      await ensureSession();
      const code = await getWechatLoginCode();
      const status = await bindWechatLoginApi(code);
      this.setData({ wechatLoginSeq: this.data.wechatLoginSeq + 1 });
      this.applyWechatLoginView(toWechatLoginView(status));
      wx.showToast({ title: "已绑定当前微信", icon: "success" });
    } catch (error) {
      wx.showToast({ title: errorMessage(error), icon: "none" });
    } finally {
      this.setData({ wechatLoginBusy: false });
    }
  },

  async unbindWechatLogin() {
    if (this.data.wechatLoginBusy) {
      return;
    }
    this.setData({ wechatLoginBusy: true });
    try {
      const status = await unbindWechatLoginApi();
      this.setData({ wechatLoginSeq: this.data.wechatLoginSeq + 1 });
      this.applyWechatLoginView(toWechatLoginView(status));
      wx.showToast({ title: "已解除绑定", icon: "none" });
    } catch (error) {
      wx.showToast({ title: errorMessage(error), icon: "none" });
    } finally {
      this.setData({ wechatLoginBusy: false });
    }
  },

  /** 点「开启报单提醒」→ 取带参二维码弹层展示 → 轮询 /status 看绑定结果。 */
  async onWechatAction() {
    if (this.data.wechatBusy || !this.data.wechatAction) {
      return;
    }
    this.setData({ wechatBusy: true });
    try {
      const { qrcode_url } = await fetchBindQrcode();
      this.setData({ wechatQrShow: true, wechatQrUrl: qrcode_url });
      this.startWechatPoll();
    } catch (error) {
      wx.showToast({ title: errorMessage(error), icon: "none" });
    } finally {
      this.setData({ wechatBusy: false });
    }
  },

  startWechatPoll() {
    this.stopWechatPoll();
    wechatPollTimer = setInterval(() => {
      void this.pollWechatBind();
    }, 2000);
  },

  stopWechatPoll() {
    if (wechatPollTimer !== null) {
      clearInterval(wechatPollTimer);
      wechatPollTimer = null;
    }
  },

  /** 扫码关注后后端写入绑定，这里看到 bound+subscribed 就关弹层。 */
  async pollWechatBind() {
    try {
      const status = await fetchWechatStatus();
      if (status.bound && status.subscribe_status === "subscribed") {
        this.stopWechatPoll();
        this.setData({ wechatQrShow: false, wechatQrUrl: "" });
        this.applyWechatView(toReminderView(status));
        wx.showToast({ title: "微信提醒已开启", icon: "success" });
      }
    } catch {
      // 轮询偶发失败不打断扫码，下一轮再查。
    }
  },

  onWechatQrClose() {
    this.stopWechatPoll();
    this.setData({ wechatQrShow: false, wechatQrUrl: "" });
    void this.loadWechat();
  },

  onLogout() {
    if (this.data.wechatLoginBusy) {
      wx.showToast({ title: "微信绑定处理中，请稍后再退出", icon: "none" });
      return;
    }
    wx.showModal({
      title: "退出登录",
      content: "退出后将解除本微信的快捷登录，下次需输入账号密码。",
      success: (result) => {
        if (!result.confirm) {
          return;
        }
        void this.doLogout();
      },
    });
  },

  async doLogout() {
    await logoutSession();
    wx.reLaunch({ url: "/pages/login/index" });
  },
});
