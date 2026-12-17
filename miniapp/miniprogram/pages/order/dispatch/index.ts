import type { components } from "../../../../types/api";
import { previewAttachment, type AttachmentCategory } from "../../../utils/attachments";
import { ensureSession, getCachedUser, hasPermission } from "../../../utils/auth";
import { displayName, yuanToWanInput } from "../../../utils/format";
import { canDispatch, goAfterStageAction, type Order } from "../../../utils/order";
import { loadBranches, loadFollowUpOptions, loadLoanOfficers, loadSalesOptions, type OptionItem } from "../../../utils/options";
import { createIdempotencyKey, errorMessage, isApiError, request } from "../../../utils/request";
import {
  buildAgencyNamePatch,
  buildAgencyPatch,
  buildCopyOrderInfo,
  buildDispatchFormInput,
  buildPickerSelectPatch,
  buildSupervisionPatch,
  cancelReasonError,
  mergeFieldErrors,
  resolvePickerOpen,
} from "./actions";
import { createDispatchData, type PickerField } from "./defaults";
import {
  buildContextLines,
  buildDispatchPayload,
  buildMaterialGroups,
  computeTotalText,
  scrollToDispatchField,
  validateDispatchForm,
  type DispatchFormInput,
  type LoanMethod,
  type Supervision,
  type SupervisionAgency,
} from "./helpers";
import { pickAndUploadMaterials } from "./materials";

let leaveTimer: number | null = null;

Page({
  data: createDispatchData(),

  onLoad(query: { id?: string; key?: string }) {
    const orderKey = (query.key || query.id || "").trim();
    this.setData({ orderKey, idempotencyKey: createIdempotencyKey() });
    if (!orderKey) {
      this.setData({ loading: false, error: "缺少订单参数" });
      return;
    }
    this.loadPage(orderKey);
  },

  onUnload() {
    if (leaveTimer !== null) {
      clearTimeout(leaveTimer);
      leaveTimer = null;
    }
  },

  async loadPage(orderKey?: string) {
    this.setData({ loading: true, error: "" });
    try {
      const key = orderKey || this.data.orderKey;
      const user = getCachedUser() || (await ensureSession());
      if (!hasPermission(user, "order.dispatch.update")) {
        this.setData({ loading: false, error: "没有派单权限" });
        return;
      }
      const [order, banks, follows, sales] = await Promise.all([
        request<Order>(`/orders/${encodeURIComponent(key)}?scope=ops`),
        loadBranches(),
        loadFollowUpOptions(),
        loadSalesOptions(),
      ]);
      if (!canDispatch(order)) {
        this.setData({
          order,
          loading: false,
          error:
            order.stage === "cancelled"
              ? "这单已取消，不能派单"
              : "这单已经派过了，不能重复派单",
        });
        return;
      }
      const lines = buildContextLines(order);
      const materials = buildMaterialGroups(order.attachments);
      const method = (order.loan_method || "商贷") as LoanMethod;
      const commercial = yuanToWanInput(order.commercial_loan_amount);
      const fund = yuanToWanInput(order.fund_loan_amount);
      const supervision = (order.supervision || "暂不确定") as Supervision;
      const supervisionAgency = (order.supervision_agency || "") as SupervisionAgency | "";
      const followUpId = order.follow_up_id || user.id;
      const followUpName = order.follow_up_name || user.name;
      this.setData({
        order,
        orderName: displayName(order.customer_name),
        orderNo: order.order_no || "还没编号",
        contextLoanLine: lines.loanLine,
        contextAppointmentLine: lines.appointmentLine,
        contextStoreLine: lines.storeLine,
        materialGroups: materials.groups,
        materialStats: materials.stats,
        canUploadMaterials: hasPermission(user, "order.case.update"),
        bankOptions: banks,
        bankBranchId: order.bank_branch_id || 0,
        bankName: order.bank_full_name || order.bank_branch_name || "",
        bankShortName: order.bank_short_name || "",
        officerId: order.officer_id || 0,
        officerName: order.officer_name || "",
        officerPhone: order.officer_phone || "",
        supervision,
        supervisionAgency,
        supervisionAgencyName: order.supervision_agency_name || "",
        needsAgency: supervision === "纯监管" || supervision === "带押过户",
        supervisionDisplay: supervisionAgency
          ? `${supervision} · ${supervisionAgency}`
          : supervision,
        loanMethod: method,
        commercialInput: commercial,
        fundInput: fund,
        totalText: computeTotalText(order, method, commercial, fund),
        followOptions: follows,
        followUpId,
        followUpName,
        followUpIsSelf: followUpId === user.id,
        receiverId: order.receiver_id || 0,
        receiverName: order.receiver_name || "",
        salesOptions: sales,
        salesId: order.sales_id || 0,
        salesName: order.sales_name || "",
        salesIsSelf: Boolean(order.sales_id && order.sales_id === user.id),
        appointmentDate: order.appointment_date || "",
        appointmentTime: order.appointment_time ? order.appointment_time.slice(0, 5) : "",
        appointmentAddress: order.appointment_address || "",
        loading: false,
      });
      if (order.bank_branch_id) {
        this.loadOfficerOptions(order.bank_branch_id, order.officer_id || 0);
      }
    } catch (error) {
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  async loadOfficerOptions(branchId: number, selectedId = 0) {
    try {
      const options = await loadLoanOfficers(branchId);
      this.setData({ officerOptions: options });
      if (selectedId) {
        const hit = options.find((item) => item.id === selectedId);
        if (hit) {
          this.setData({ officerName: hit.name, officerPhone: hit.sub || this.data.officerPhone });
        }
      }
    } catch (error) {
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  openPicker(field: PickerField) {
    const result = resolvePickerOpen(field, this.data);
    if (result.toast) {
      wx.showToast({ title: result.toast, icon: "none" });
      return;
    }
    if (result.picker) {
      this.setData({ picker: result.picker });
    }
  },

  onOpenBankPicker() {
    this.openPicker("bank");
  },

  onOpenOfficerPicker() {
    this.openPicker("officer");
  },

  onOpenFollowPicker() {
    this.openPicker("follow");
  },

  onOpenReceiverPicker() {
    this.openPicker("receiver");
  },

  onOpenSalesPicker() {
    this.openPicker("sales");
  },

  onPickerClose() {
    this.setData({ picker: { ...this.data.picker, show: false } });
  },

  onPickerSelect(
    event: WechatMiniprogram.CustomEvent<{ id: number; name: string; item: OptionItem }>,
  ) {
    const field = this.data.picker.field;
    const me = field === "follow" || field === "sales" ? getCachedUser() : null;
    const { patch, loadOfficerId } = buildPickerSelectPatch(field, event.detail, me);
    if (patch) {
      this.setData(patch);
    }
    if (loadOfficerId !== null) {
      this.loadOfficerOptions(loadOfficerId);
    }
    this.onPickerClose();
  },

  onSupervisionTap(event: WechatMiniprogram.TouchEvent) {
    const { value } = event.currentTarget.dataset as { value?: Supervision };
    if (!value) {
      return;
    }
    this.setData(buildSupervisionPatch(value, this.data.supervisionAgency));
  },

  onAgencyTap(event: WechatMiniprogram.TouchEvent) {
    const { value } = event.currentTarget.dataset as { value?: SupervisionAgency };
    if (!value) {
      return;
    }
    this.setData(buildAgencyPatch(value, this.data.supervision));
  },

  onAgencyNameInput(event: WechatMiniprogram.Input) {
    this.setData(
      buildAgencyNamePatch(
        event.detail.value,
        this.data.supervision,
        this.data.supervisionAgency,
      ),
    );
  },

  onLoanMethodTap(event: WechatMiniprogram.TouchEvent) {
    const { value } = event.currentTarget.dataset as { value?: LoanMethod };
    if (!value) {
      return;
    }
    this.setData(
      {
        loanMethod: value,
        "errors.commercial_loan_amount": "",
        "errors.fund_loan_amount": "",
      },
      () => this.recomputeTotal(),
    );
  },

  onMoneyInput(event: WechatMiniprogram.Input) {
    const field = event.currentTarget.dataset.field as "commercialInput" | "fundInput";
    const value = event.detail.value.replace(/[^\d.]/g, "");
    const errorKey =
      field === "commercialInput" ? "commercial_loan_amount" : "fund_loan_amount";
    this.setData({ [field]: value, [`errors.${errorKey}`]: "" }, () => this.recomputeTotal());
  },

  recomputeTotal() {
    this.setData({
      totalText: computeTotalText(
        this.data.order,
        this.data.loanMethod,
        this.data.commercialInput,
        this.data.fundInput,
      ),
    });
  },

  onAppointmentDateChange(event: WechatMiniprogram.PickerChange) {
    this.setData({ appointmentDate: String(event.detail.value), "errors.appointment_date": "" });
  },

  onAppointmentTimeChange(event: WechatMiniprogram.PickerChange) {
    this.setData({ appointmentTime: String(event.detail.value), "errors.appointment_time": "" });
  },

  onAddressInput(event: WechatMiniprogram.Input) {
    this.setData({ appointmentAddress: event.detail.value, "errors.appointment_address": "" });
  },

  /** 039：复制当前派单信息（取当前表单值 + 订单值），提交前即可发送。 */
  onCopyOrderInfo() {
    const text = buildCopyOrderInfo(this.data);
    if (text === null) {
      return;
    }
    wx.setClipboardData({
      data: text,
      fail: () => wx.showToast({ title: "复制失败，请重试", icon: "none" }),
    });
  },

  onToggleMaterials() {
    this.setData({ materialsOpen: !this.data.materialsOpen });
  },

  async onMaterialPreview(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset as { id?: number };
    const order = this.data.order;
    if (!id || !order) {
      return;
    }
    const attachment = (order.attachments || []).find((item) => item.id === id);
    if (!attachment) {
      return;
    }
    try {
      await previewAttachment(order.id, attachment);
    } catch (error) {
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  async onMaterialAdd(event: WechatMiniprogram.TouchEvent) {
    const { category } = event.currentTarget.dataset as { category?: string };
    if (!category) {
      return;
    }
    if (this.data.uploadingMaterials) {
      return;
    }
    const order = this.data.order;
    if (!order) {
      return;
    }
    this.setData({ uploadingMaterials: true });
    try {
      await pickAndUploadMaterials({
        category: category as AttachmentCategory,
        orderId: order.id,
        canUpload: this.data.canUploadMaterials,
        onProgress: (text: string) => this.setData({ uploadingText: text }),
        onUploaded: () => this.refreshAttachments(),
      });
    } finally {
      this.setData({ uploadingMaterials: false, uploadingText: "" });
    }
  },

  async refreshAttachments() {
    const order = await request<Order>(
      `/orders/${encodeURIComponent(this.data.orderKey)}?scope=ops`,
    );
    const materials = buildMaterialGroups(order.attachments);
    this.setData({
      order,
      materialGroups: materials.groups,
      materialStats: materials.stats,
    });
  },

  buildFormInput(): DispatchFormInput {
    return buildDispatchFormInput(this.data);
  },

  async onSubmit() {
    if (this.data.submitting) {
      return;
    }
    const { errors, firstField } = validateDispatchForm(this.buildFormInput());
    if (Object.keys(errors).length > 0) {
      this.setData({ errors });
      scrollToDispatchField(firstField);
      return;
    }
    const order = this.data.order;
    if (!order) {
      return;
    }
    this.setData({ submitting: true, errors: {} });
    try {
      const payload: components["schemas"]["OrderDispatch"] = buildDispatchPayload({
        ...this.buildFormInput(),
        receiverId: this.data.receiverId,
      });
      const updated = await request<Order>(`/orders/${order.id}/dispatch`, {
        method: "PATCH",
        data: payload,
        idempotencyKey: this.data.idempotencyKey || createIdempotencyKey(),
      });
      this.setData({ idempotencyKey: "" });
      // 与签单/批复/放款页一致：成功即复位提交态，导航失败时按钮不会永久置灰。
      this.setData({ submitting: false });
      wx.showToast({ title: "派好了", icon: "success" });
      // 038：派单成功直接进签单确认页，不再回首页/停留当前页。
      leaveTimer = setTimeout(() => goAfterStageAction("dispatch", updated, "ops"), 600);
    } catch (error) {
      this.setData({ submitting: false });
      this.handleSubmitError(error);
    }
  },

  handleSubmitError(error: unknown) {
    const merged = mergeFieldErrors(this.data.errors, error);
    if (merged) {
      this.setData({ errors: merged.errors });
      scrollToDispatchField(merged.firstField);
      return;
    }
    wx.showToast({ title: errorMessage(error), icon: "none" });
  },

  onOpenCancel() {
    this.setData({
      cancelSheet: true,
      cancelSubtitle: `${this.data.orderNo} · ${this.data.orderName} · 派单`,
      cancelReason: "",
      cancelError: "",
      cancelIdempotencyKey: createIdempotencyKey(),
    });
  },

  onCloseCancel() {
    if (this.data.cancelSubmitting) {
      return;
    }
    this.setData({ cancelSheet: false });
  },

  onCancelReasonInput(event: WechatMiniprogram.Input) {
    this.setData({ cancelReason: event.detail.value, cancelError: "" });
  },

  async onSubmitCancel() {
    if (this.data.cancelSubmitting) {
      return;
    }
    const reason = this.data.cancelReason.trim();
    const reasonError = cancelReasonError(reason);
    if (reasonError) {
      this.setData({ cancelError: reasonError });
      return;
    }
    const order = this.data.order;
    if (!order) {
      return;
    }
    this.setData({ cancelSubmitting: true, cancelError: "" });
    try {
      await request<Order>(`/orders/${order.id}/cancel`, {
        method: "POST",
        data: { reason },
        idempotencyKey: this.data.cancelIdempotencyKey || createIdempotencyKey(),
      });
      this.setData({ cancelIdempotencyKey: "", cancelSheet: false });
      wx.showToast({ title: "已取消", icon: "success" });
      setTimeout(() => {
        wx.switchTab({ url: "/pages/ops/index/index" });
      }, 600);
    } catch (error) {
      if (isApiError(error) && error.fieldErrors.reason) {
        this.setData({ cancelError: error.fieldErrors.reason });
      } else {
        wx.showToast({ title: errorMessage(error), icon: "none" });
      }
    } finally {
      this.setData({ cancelSubmitting: false });
    }
  },

  onRetry() {
    this.loadPage();
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.switchTab({ url: "/pages/ops/index/index" });
  },
});
