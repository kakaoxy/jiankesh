import {
  canAccessOpsWorkbench,
  ensureSession,
  getCachedUser,
  homePath,
  resolveDefaultWorkbench,
  setProfileLedgerTab,
} from "../../../utils/auth";
import { todayISO } from "../../../utils/format";
import { createIdempotencyKey, errorMessage, isApiError, request } from "../../../utils/request";
import { actionHandlers } from "./handlers-actions";
import { ledgerHandlers } from "./handlers-ledger";
import { opsHandlers } from "./handlers-ops";
import { salesHandlers } from "./handlers-sales";
import { buildLedgerPatch } from "./ledger";
import { createInitialData } from "./page-data";
import type { MerchantLedger, OrderDetail } from "./types";
import { emptyBar } from "./view-common";
import { buildLedgerBar, buildOrderView } from "./view-model";

/** 销售视角的两块可编辑表单：onShow 静默刷新时必须保护未保存的草稿。 */
const FORM_KEYS = ["houseForm", "houseSummary", "customerForm", "customerSummary"] as const;

function formBaseline(data: WechatMiniprogram.IAnyObject): string {
  return JSON.stringify(FORM_KEYS.map((key) => data[key] ?? null));
}

/** 046：第二销售人只看协作订单，不进入销售编辑态。 */
function isSalesReadOnly(order: OrderDetail, mode: "sales" | "ops"): boolean {
  const user = getCachedUser();
  return mode === "sales" && Boolean(order.sales_id) && Boolean(user) && order.sales_id !== user?.id;
}

/**
 * 订单详情页（032 §5.4 销售视角标准/已放款变体 + §5.12 跟单视角）。
 * 路由：/pages/order/detail/index?id=&mode=sales|ops&tab=ledger
 * 本文件只保留生命周期、数据装载与通用交互；展示映射与分组事件在同目录模块。
 */

Page({
  data: createInitialData(),

  onLoad(query: Record<string, string | undefined>) {
    const mode: "sales" | "ops" = query.mode === "ops" ? "ops" : "sales";
    const variant: "standard" | "ledger" =
      mode === "sales" && query.tab === "ledger" ? "ledger" : "standard";
    const orderId = (query.id || "").trim();
    const attachmentWarning = (query.highlight || "").indexOf("dispatch-attachments") >= 0;
    this.setData(
      {
        mode,
        variant,
        orderId,
        attachmentWarning,
        ...(attachmentWarning ? { "sections.customer": true } : {}),
        today: todayISO(),
        policyKey: createIdempotencyKey(),
        houseKey: createIdempotencyKey(),
        customerKey: createIdempotencyKey(),
        reassignKey: createIdempotencyKey(),
        cancelKey: createIdempotencyKey(),
        actionKey: createIdempotencyKey(),
        reassignRequestKey: createIdempotencyKey(),
      },
      () => {
        if (!orderId) {
          this.setData({ loading: false, error: "缺少订单参数，返回列表重试" });
          return;
        }
        void this.loadPage();
      },
    );
  },

  /**
   * 038：从阶段页返回（含完成动作后回退）时刷新订单，避免看到旧阶段。
   * 首次 onShow 发生在 onLoad 的 loadPage 完成前，此时 order 为空，不会重复请求。
   * 静默刷新：不切骨架屏（不闪屏、不丢滚动位置），也不覆盖用户未保存的表单草稿。
   */
  onShow() {
    if (!this.data.order || this.data.loading) {
      return;
    }
    void this.loadPage({ silent: true });
  },

  async loadPage(options: { silent?: boolean } = {}) {
    const silent = Boolean(options.silent) && Boolean(this.data.order);
    if (silent) {
      this.setData({ error: "", forbidden: false });
    } else {
      this.setData({ loading: true, error: "", forbidden: false });
    }
    try {
      // 静默刷新跳过 /auth/me：token 失效时请求层会统一 401 跳登录，不必每次多打一次会话校验。
      if (!silent) {
        await ensureSession();
      }
      // mode 即当前工作台：ops 走后端跟单数据范围（未分配 + 本人）；sales 走销售脱敏视图。
      const order = await request<OrderDetail>(
        `/orders/${encodeURIComponent(this.data.orderId)}?scope=${this.data.mode}`,
      );
      const readOnly = isSalesReadOnly(order, this.data.mode);
      this.applyOrder(order, { preserveForms: silent });
      this.setData({ loading: false });
      if (this.data.mode === "sales" && !readOnly) {
        await this.loadLedger();
      }
    } catch (error) {
      if (isApiError(error) && (error.statusCode === 403 || error.statusCode === 404)) {
        if (this.data.mode === "ops" && error.statusCode === 403) {
          if (error.code === 40303) {
            wx.reLaunch({ url: "/pages/login/index" });
            return;
          }
          // 报单提醒广播给全部跟单权限员工，但详情只允许未分配/本人跟单（及管理员/财务）。
          // 非认领收件人点击后回跟单首页并提示，避免落在误导性的“这单不在你名下”。
          const user = getCachedUser();
          const target = canAccessOpsWorkbench(user)
            ? "/pages/ops/index/index"
            : homePath(resolveDefaultWorkbench(user));
          wx.reLaunch({
            url: target,
            success() {
              wx.showToast({ title: "该单不在你的跟单范围", icon: "none" });
            },
          });
          return;
        }
        this.setData({ loading: false, forbidden: true });
        return;
      }
      // 静默刷新失败时保留当前画面（展开态/滚动/草稿），不做整页报错。
      if (silent) {
        return;
      }
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  applyOrder(order: OrderDetail, options: { preserveForms?: boolean } = {}) {
    const readOnly = isSalesReadOnly(order, this.data.mode);
    const variant = readOnly ? "standard" : this.data.variant;
    const patch = buildOrderView(order, this.data.mode, variant, this.data.ledger);
    patch.readOnly = readOnly;
    if (readOnly) {
      patch.variant = "standard";
      patch.bar = emptyBar();
    }
    const dirty = formBaseline(this.data) !== this.data.formsBaseline;
    if (options.preserveForms && dirty) {
      // 有未保存输入：保留本地草稿（含错误提示），只用服务端值刷新只读部分。
      for (const key of FORM_KEYS) {
        patch[key] = this.data[key];
      }
    }
    patch.formsBaseline = formBaseline({ ...this.data, ...patch });
    this.setData(patch);
  },

  async loadLedger() {
    this.setData({ ledgerLoading: true, ledgerError: "" });
    try {
      const ledger = await request<MerchantLedger>(
        `/orders/${encodeURIComponent(this.data.orderId)}/merchant-ledger`,
      );
      this.applyLedger(ledger);
    } catch (error) {
      if (isApiError(error) && error.statusCode === 403) {
        this.setData({ ledgerLoading: false, ledgerDenied: true, ledgerError: "" });
        return;
      }
      this.setData({ ledgerLoading: false, ledgerError: errorMessage(error) });
    }
  },

  applyLedger(ledger: MerchantLedger) {
    const order = this.data.order;
    if (!order) {
      return;
    }
    this.setData({
      ...buildLedgerPatch(ledger, order, this.data.policyEditing),
      ...(this.data.mode === "sales" && this.data.variant === "ledger"
        ? buildLedgerBar(order, "ledger", ledger)
        : {}),
    });
  },

  onRetry() {
    void this.loadPage();
  },

  onBack() {
    const pages = getCurrentPages();
    if (this.data.variant === "ledger") {
      // 038：账本已合入「我的」页，回商户账本段。
      setProfileLedgerTab("merchant");
      wx.switchTab({ url: "/pages/profile/index" });
      return;
    }
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    if (this.data.mode === "ops") {
      wx.reLaunch({ url: "/pages/ops/index/index" });
      return;
    }
    wx.reLaunch({ url: "/pages/index/index" });
  },

  onCall(event: WechatMiniprogram.TouchEvent) {
    const phone = String((event.currentTarget.dataset as { phone?: string }).phone || "");
    if (!phone) {
      return;
    }
    wx.makePhoneCall({ phoneNumber: phone });
  },

  onToggleSection(event: WechatMiniprogram.TouchEvent) {
    const section = String((event.currentTarget.dataset as { section?: string }).section || "");
    if (!section) {
      return;
    }
    const key = `sections.${section}`;
    this.setData({ [key]: !(this.data.sections as Record<string, boolean>)[section] });
  },

  onBarAction() {
    const action = this.data.bar.action;
    const id = encodeURIComponent(this.data.orderId);
    if (action === "business-confirm") {
      wx.navigateTo({ url: `/pages/order/business-confirm/index?id=${id}` });
      return;
    }
    if (action === "ledger") {
      // 038：返回「我的」页的商户账本段（switchTab 不能带参，用 storage 传目标段）。
      setProfileLedgerTab("merchant");
      wx.switchTab({ url: "/pages/profile/index" });
      return;
    }
    const routes: Record<string, string> = {
      transfer: `/pages/order/transfer/index?id=${id}&mode=${this.data.mode}`,
      dispatch: `/pages/order/dispatch/index?id=${id}&mode=ops`,
      "sign-confirm": `/pages/order/sign-confirm/index?id=${id}`,
      approval: `/pages/order/approval/index?id=${id}`,
      disbursement: `/pages/order/disbursement/index?id=${id}`,
    };
    const url = routes[action];
    if (url) {
      wx.navigateTo({ url });
    }
  },

  ...actionHandlers,
  ...ledgerHandlers,
  ...salesHandlers,
  ...opsHandlers,
});
