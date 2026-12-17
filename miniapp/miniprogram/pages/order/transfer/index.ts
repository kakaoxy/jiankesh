/**
 * 过户文件（032 §5.6 / TransferMaterials.dc.html）。
 * 三组日期独立保存；材料上传/移除即时生效；终态只读。
 *
 * 写权限按 D20：复用 order.appointment.update 并限本人已批/已放款单，后端按单归属校验。
 */
import { ensureSession, hasPermission, type LoginUser } from "../../../utils/auth";
import { displayName, formatDate, formatWan, todayISO } from "../../../utils/format";
import {
  canMaintainTransfer,
  resolvePhase,
  type Order,
  type WorkbenchMode,
} from "../../../utils/order";
import { errorMessage, isApiError, request, createIdempotencyKey } from "../../../utils/request";
import {
  chooseAttachment,
  previewAttachment,
  uploadAttachment,
  validatePickedFile,
  type Attachment,
  type PickedFile,
} from "../../../utils/attachments";
import {
  buildGroups,
  canEnterTransfer,
  maintainedCount,
  progressPercent,
  type TransferGroupView,
  type TransferSnapshot,
} from "./helpers";

interface PageQuery {
  id?: string;
  mode?: string;
}

Page({
  data: {
    loading: true,
    error: "",
    permissionError: false,
    blocked: false,
    mode: "sales" as WorkbenchMode,
    orderId: 0,
    order: null as Order | null,
    user: null as LoginUser | null,
    today: "",
    orderNo: "",
    pillText: "",
    pillTone: "green",
    nameLine: "",
    metaLine: "",
    maintainedCount: 0,
    progress: 0,
    groups: [] as TransferGroupView[],
    readonly: false,
    savingGroup: "",
    drafts: {} as Record<string, string>,
    touchedGroups: {} as Record<string, boolean>,
    pendingFiles: {} as Record<string, PickedFile>,
    slotErrors: {} as Record<string, string>,
    uploadingSlots: {} as Record<string, boolean>,
    saveKeys: {} as Record<string, string>,
  },

  onLoad(query: PageQuery) {
    const orderId = Number(query.id || 0);
    const mode: WorkbenchMode = query.mode === "ops" ? "ops" : "sales";
    this.setData({ orderId, mode, today: todayISO() });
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

  async initialize() {
    this.setData({ loading: true, error: "", blocked: false, permissionError: false });
    try {
      const user = await ensureSession();
      // 销售工作台（mode=sales）固定走销售脱敏视图；跟单工作台保留既有口径（范围由后端写权限兜底）。
      const detailPath =
        this.data.mode === "sales"
          ? `/orders/${this.data.orderId}?scope=sales`
          : `/orders/${this.data.orderId}`;
      const order = await request<Order>(detailPath);
      const opsMode = this.data.mode === "ops";
      if (opsMode) {
        if (!hasPermission(user, "order.case.update") && !hasPermission(user, "order.case.view")) {
          this.setData({ loading: false, permissionError: true });
          return;
        }
      } else if (order.sales_id !== user.id) {
        this.setData({ loading: false, permissionError: true });
        return;
      }
      if (!canEnterTransfer(order)) {
        this.setData({
          loading: false,
          blocked: true,
        });
        return;
      }
      const writable = opsMode
        ? hasPermission(user, "order.case.update")
        : hasPermission(user, "order.appointment.update");
      const readonly =
        !writable ||
        order.stage === "done" ||
        order.stage === "cancelled" ||
        !canMaintainTransfer(order, this.data.mode);
      this.setData({ user, order, readonly });
      this.updateHeader(order);
      this.applySnapshot(order.transfer_maintenance || null);
      this.setData({ loading: false });
    } catch (error) {
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  updateHeader(order: Order) {
    const phase = resolvePhase(order, this.data.mode);
    const disbursementAmount = order.disbursement_amount || order.approval_amount || "";
    this.setData({
      orderNo: order.order_no || "还没编号",
      pillText: phase.label,
      pillTone: phase.tone,
      nameLine: displayName(order.customer_name),
      metaLine: [
        order.bank_short_name || order.approval_bank_short || order.intention_bank_short || "",
        disbursementAmount ? `放款 ${formatWan(disbursementAmount)} 万` : "",
        order.disbursement_date ? formatDate(order.disbursement_date) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    });
  },

  applySnapshot(snapshot: TransferSnapshot | null) {
    const groups = buildGroups(snapshot);
    const touched = this.data.touchedGroups;
    const drafts = this.data.drafts;
    groups.forEach((group) => {
      if (touched[group.key]) {
        const draft = drafts[group.key] || "";
        group.date = draft;
        group.dateDisplay = draft;
        group.hasDate = Boolean(draft);
      }
      group.slots.forEach((slot) => {
        slot.uploading = Boolean(this.data.uploadingSlots[slot.key]);
        slot.error = this.data.slotErrors[slot.key] || "";
      });
    });
    const count = maintainedCount(snapshot);
    this.setData({
      groups,
      maintainedCount: count,
      progress: progressPercent(count),
    });
  },

  async refreshSnapshot() {
    const detailPath =
      this.data.mode === "sales"
        ? `/orders/${this.data.orderId}?scope=sales`
        : `/orders/${this.data.orderId}`;
    const order = await request<Order>(detailPath);
    this.setData({ order });
    this.updateHeader(order);
    this.applySnapshot(order.transfer_maintenance || null);
  },

  // ---------- 日期 ----------
  onDateChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    const index = Number(event.currentTarget.dataset.index);
    const value = event.detail.value;
    if (Number.isNaN(index) || !this.data.groups[index]) {
      return;
    }
    const group = this.data.groups[index];
    this.setData({
      [`groups[${index}].date`]: value,
      [`groups[${index}].dateDisplay`]: value,
      [`groups[${index}].hasDate`]: Boolean(value),
      [`groups[${index}].error`]: "",
      [`drafts.${group.key}`]: value,
      [`touchedGroups.${group.key}`]: true,
    });
  },

  onClearDate(event: WechatMiniprogram.TouchEvent) {
    const index = Number(event.currentTarget.dataset.index);
    if (Number.isNaN(index) || !this.data.groups[index]) {
      return;
    }
    const group = this.data.groups[index];
    this.setData({
      [`groups[${index}].date`]: "",
      [`groups[${index}].dateDisplay`]: "",
      [`groups[${index}].hasDate`]: false,
      [`groups[${index}].error`]: "",
      [`drafts.${group.key}`]: "",
      [`touchedGroups.${group.key}`]: true,
    });
  },

  async onSaveGroup(event: WechatMiniprogram.TouchEvent) {
    if (this.data.readonly || this.data.savingGroup) {
      return;
    }
    const index = Number(event.currentTarget.dataset.index);
    const group = this.data.groups[index];
    if (!group) {
      return;
    }
    const saveKey = this.data.saveKeys[group.key] || createIdempotencyKey();
    this.setData({
      savingGroup: group.key,
      [`groups[${index}].error`]: "",
      [`saveKeys.${group.key}`]: saveKey,
    });
    try {
      const snapshot = await request<TransferSnapshot>(
        `/orders/${this.data.orderId}/transfer-maintenance/${group.key}`,
        {
          method: "PUT",
          data: { date: group.date || null },
          idempotencyKey: saveKey,
        },
      );
      this.setData({
        [`touchedGroups.${group.key}`]: false,
        [`drafts.${group.key}`]: group.date || "",
        [`saveKeys.${group.key}`]: "",
      });
      this.applySnapshot(snapshot);
      wx.showToast({ title: "已保存", icon: "none" });
    } catch (error) {
      const message =
        isApiError(error) && error.fieldErrors.date ? error.fieldErrors.date : errorMessage(error);
      this.setData({
        [`groups[${index}].error`]: message,
      });
      wx.showToast({ title: message, icon: "none" });
    } finally {
      this.setData({ savingGroup: "" });
    }
  },

  // ---------- 材料 ----------
  onSlotTap(event: WechatMiniprogram.TouchEvent) {
    const groupIndex = Number(event.currentTarget.dataset.groupIndex);
    const slotIndex = Number(event.currentTarget.dataset.slotIndex);
    const group = this.data.groups[groupIndex];
    if (!group) {
      return;
    }
    const slot = group.slots[slotIndex];
    if (!slot) {
      return;
    }
    if (slot.attachment) {
      if (this.data.readonly) {
        this.preview(slot.attachment);
        return;
      }
      const attachment = slot.attachment;
      wx.showActionSheet({
        itemList: ["预览", "移除"],
        success: (result) => {
          if (result.tapIndex === 0) {
            this.preview(attachment);
          } else {
            this.confirmRemove(groupIndex, slotIndex);
          }
        },
      });
      return;
    }
    if (this.data.readonly) {
      return;
    }
    const pending = this.data.pendingFiles[slot.key];
    if (pending) {
      this.uploadSlot(groupIndex, slotIndex, pending);
      return;
    }
    this.chooseAndUpload(groupIndex, slotIndex);
  },

  async chooseAndUpload(groupIndex: number, slotIndex: number) {
    const file = await chooseAttachment();
    if (!file) {
      return;
    }
    const invalid = validatePickedFile(file);
    if (invalid) {
      wx.showToast({ title: invalid, icon: "none" });
      return;
    }
    this.uploadSlot(groupIndex, slotIndex, file);
  },

  async uploadSlot(groupIndex: number, slotIndex: number, file: PickedFile) {
    const group = this.data.groups[groupIndex];
    const slot = group && group.slots[slotIndex];
    if (!group || !slot) {
      return;
    }
    const key = slot.key;
    this.setData({
      [`groups[${groupIndex}].slots[${slotIndex}].uploading`]: true,
      [`groups[${groupIndex}].slots[${slotIndex}].error`]: "",
      [`slotErrors.${key}`]: "",
      [`uploadingSlots.${key}`]: true,
    });
    try {
      await uploadAttachment(this.data.orderId, "disbursed", slot.category, file);
      const pending = { ...this.data.pendingFiles };
      delete pending[key];
      this.setData({ pendingFiles: pending, [`uploadingSlots.${key}`]: false });
      await this.refreshSnapshot();
      wx.showToast({ title: "已上传", icon: "none" });
    } catch (error) {
      const message =
        isApiError(error) && error.fieldErrors.file ? error.fieldErrors.file : errorMessage(error);
      this.setData({
        [`groups[${groupIndex}].slots[${slotIndex}].uploading`]: false,
        [`groups[${groupIndex}].slots[${slotIndex}].error`]: message,
        [`slotErrors.${key}`]: message,
        [`uploadingSlots.${key}`]: false,
        [`pendingFiles.${key}`]: file,
      });
      wx.showToast({ title: message, icon: "none" });
    }
  },

  async preview(attachment: Attachment) {
    try {
      await previewAttachment(this.data.orderId, attachment);
    } catch (error) {
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  onPreviewMaterial(event: WechatMiniprogram.TouchEvent) {
    const groupIndex = Number(event.currentTarget.dataset.groupIndex);
    const slotIndex = Number(event.currentTarget.dataset.slotIndex);
    const group = this.data.groups[groupIndex];
    const slot = group && group.slots[slotIndex];
    if (slot && slot.attachment) {
      this.preview(slot.attachment);
    }
  },

  onRemoveMaterial(event: WechatMiniprogram.TouchEvent) {
    if (this.data.readonly) {
      return;
    }
    const groupIndex = Number(event.currentTarget.dataset.groupIndex);
    const slotIndex = Number(event.currentTarget.dataset.slotIndex);
    this.confirmRemove(groupIndex, slotIndex);
  },

  confirmRemove(groupIndex: number, slotIndex: number) {
    const group = this.data.groups[groupIndex];
    const slot = group && group.slots[slotIndex];
    if (!group || !slot || !slot.attachment) {
      return;
    }
    const attachment = slot.attachment;
    wx.showModal({
      title: "移除这份材料？",
      content: `移除「${slot.label}」后，本组需要重新上传才能算完成。`,
      confirmText: "移除",
      confirmColor: "#cc0000",
      cancelText: "取消",
      success: async (result) => {
        if (!result.confirm) {
          return;
        }
        try {
          await request(`/orders/${this.data.orderId}/attachments/${attachment.id}`, {
            method: "DELETE",
          });
          await this.refreshSnapshot();
          wx.showToast({ title: "已移除", icon: "none" });
        } catch (error) {
          const message =
            isApiError(error) && error.fieldErrors.file
              ? error.fieldErrors.file
              : errorMessage(error);
          wx.showToast({ title: message, icon: "none" });
        }
      },
    });
  },

  onDone() {
    const pages = getCurrentPages();
    const previous = pages.length > 1 ? pages[pages.length - 2] : null;
    if (previous && previous.route === "pages/order/detail/index") {
      wx.navigateBack();
      return;
    }
    wx.redirectTo({
      url: `/pages/order/detail/index?id=${this.data.orderId}&mode=${this.data.mode}`,
    });
  },
});
