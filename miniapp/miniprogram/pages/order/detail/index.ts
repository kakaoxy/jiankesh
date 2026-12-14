import { ensureSession } from "../../../utils/auth";
import { todayISO } from "../../../utils/format";
import { createIdempotencyKey, errorMessage, isApiError, request } from "../../../utils/request";
import { actionHandlers } from "./handlers-actions";
import { ledgerHandlers } from "./handlers-ledger";
import { opsHandlers } from "./handlers-ops";
import { salesHandlers } from "./handlers-sales";
import { buildLedgerPatch } from "./ledger";
import { createInitialData } from "./page-data";
import type { MerchantLedger, OrderDetail } from "./types";
import { buildLedgerBar, buildOrderView } from "./view-model";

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
   */
  onShow() {
    if (!this.data.order || this.data.loading) {
      return;
    }
    void this.loadPage();
  },

  async loadPage() {
    this.setData({ loading: true, error: "", forbidden: false });
    try {
      await ensureSession();
      const order = await request<OrderDetail>(
        `/orders/${encodeURIComponent(this.data.orderId)}`,
      );
      this.applyOrder(order);
      this.setData({ loading: false });
      if (this.data.mode === "sales") {
        await this.loadLedger();
      }
    } catch (error) {
      if (isApiError(error) && (error.statusCode === 403 || error.statusCode === 404)) {
        this.setData({ loading: false, forbidden: true });
        return;
      }
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  applyOrder(order: OrderDetail) {
    this.setData(buildOrderView(order, this.data.mode, this.data.variant, this.data.ledger));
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
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    if (this.data.mode === "ops") {
      wx.reLaunch({ url: "/pages/ops/index/index" });
      return;
    }
    wx.reLaunch({
      url: this.data.variant === "ledger" ? "/pages/ledger/merchant/index" : "/pages/index/index",
    });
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
      const pages = getCurrentPages();
      const previous = pages.length > 1 ? pages[pages.length - 2] : null;
      if (previous && previous.route === "pages/ledger/merchant/index") {
        wx.navigateBack();
      } else {
        wx.redirectTo({ url: "/pages/ledger/merchant/index" });
      }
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
