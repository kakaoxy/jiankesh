/**
 * 业务确认（032 §5.5 / BusinessConfirm.dc.html + Piece-2）。
 * 页面索引只保留生命周期与事件编排；视图/动作见 actions.ts，数据结构见 page-data.ts。
 */
import { ensureSession, type LoginUser } from "../../../utils/auth";
import { errorMessage, request, createIdempotencyKey } from "../../../utils/request";
import type { Order } from "../../../utils/order";
import {
  applyHeader,
  applyReadonly,
  closeAgentPicker,
  closeCreateAgent,
  closeReject,
  confirmBusiness,
  confirmCreateAgent,
  confirmReject,
  isEditable,
  loadAgentOptions,
  loadLedger,
  openAgentPicker,
  openCreateAgent,
  openReject,
  selectAgent,
  togglePolicy,
  updateCreateAgentName,
  updateCreateAgentPhone,
  updatePolicyInput,
  updateRejectReason,
  type BusinessConfirmPage,
} from "./actions";
import {
  initialBusinessConfirmData,
  type BusinessConfirmData,
} from "./page-data";
import type { PolicyForm } from "./helpers";

interface PageQuery {
  id?: string;
}

Page({
  data: initialBusinessConfirmData() as BusinessConfirmData,

  onLoad(query: PageQuery) {
    const orderId = Number(query.id || 0);
    this.setData({ orderId, submitKey: createIdempotencyKey() });
    if (!orderId) {
      this.setData({ loading: false, error: "缺少订单参数" });
      return;
    }
    this.initialize();
  },

  onRetry() {
    this.initialize();
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: "/pages/index/index" });
  },

  context<T>(): T {
    return this as unknown as T;
  },

  async initialize() {
    this.setData({ loading: true, error: "", permissionError: false });
    try {
      const user: LoginUser = await ensureSession();
      // 销售工作台页面固定走销售脱敏视图：双角色兼跟单时也不在此页下发完整客户 PII。
      const order = await request<Order>(`/orders/${this.data.orderId}?scope=sales`);
      if (order.sales_id !== user.id) {
        this.setData({ loading: false, permissionError: true });
        return;
      }
      applyHeader(this.context<BusinessConfirmPage>(), order);
      if (!isEditable(order)) {
        if (order.business_confirm === "confirmed" || order.business_confirm === "rejected") {
          applyReadonly(this.context<BusinessConfirmPage>(), order, user);
          this.setData({ loading: false });
          return;
        }
        this.setData({
          loading: false,
          error:
            order.approval_result === "pending"
              ? "审批还没登记，暂时不能确认"
              : "当前阶段的单不能做业务确认",
        });
        return;
      }
      this.setData({ user, order, ledgerDirty: false, ledgerSaved: false });
      await Promise.all([
        loadAgentOptions(this.context<BusinessConfirmPage>(), order),
        loadLedger(this.context<BusinessConfirmPage>(), order),
      ]);
      this.setData({ loading: false });
    } catch (error) {
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  // ---------- 事件编排 ----------
  onRetryLedger() {
    if (this.data.order) {
      loadLedger(this.context<BusinessConfirmPage>(), this.data.order);
    }
  },

  onOpenAgentPicker() {
    openAgentPicker(this.context<BusinessConfirmPage>());
  },

  onCloseAgentPicker() {
    closeAgentPicker(this.context<BusinessConfirmPage>());
  },

  onAgentSelect(event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>) {
    selectAgent(this.context<BusinessConfirmPage>(), event.detail.id, event.detail.name);
  },

  onOpenCreateAgent() {
    openCreateAgent(this.context<BusinessConfirmPage>());
  },

  onCloseCreateAgent() {
    closeCreateAgent(this.context<BusinessConfirmPage>());
  },

  onCreateAgentNameInput(event: WechatMiniprogram.Input) {
    updateCreateAgentName(this.context<BusinessConfirmPage>(), event.detail.value);
  },

  onCreateAgentPhoneInput(event: WechatMiniprogram.Input) {
    updateCreateAgentPhone(this.context<BusinessConfirmPage>(), event.detail.value);
  },

  async onCreateAgentConfirm() {
    if (this.data.creatingAgent) {
      return;
    }
    await confirmCreateAgent(this.context<BusinessConfirmPage>());
  },

  onPolicyInput(event: WechatMiniprogram.Input) {
    updatePolicyInput(
      this.context<BusinessConfirmPage>(),
      event.currentTarget.dataset.field as keyof PolicyForm,
      event.detail.value,
    );
  },

  onPolicyToggle(event: WechatMiniprogram.TouchEvent) {
    togglePolicy(
      this.context<BusinessConfirmPage>(),
      event.currentTarget.dataset.field as string,
      event.currentTarget.dataset.value as string,
    );
  },

  onOpenReject() {
    openReject(this.context<BusinessConfirmPage>());
  },

  onCloseReject() {
    closeReject(this.context<BusinessConfirmPage>());
  },

  onRejectReasonInput(event: WechatMiniprogram.Input) {
    updateRejectReason(this.context<BusinessConfirmPage>(), event.detail.value);
  },

  async onConfirmReject() {
    await confirmReject(this.context<BusinessConfirmPage>());
  },

  async onConfirm() {
    if (this.data.submitting) {
      return;
    }
    await confirmBusiness(this.context<BusinessConfirmPage>());
  },
});
