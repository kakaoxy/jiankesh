import { loadBranches, loadLoanOfficers, type OptionItem } from "../../../utils/options";
import { createIdempotencyKey, errorMessage, request } from "../../../utils/request";
import type { DetailPageLike } from "./page-data";
import type { OrderDetail } from "./types";

/** 画布外动作（032 §5.18.2）：取消预约/反馈取消、完结归档、改派申请。 */

export const actionHandlers = {
  onBarSecondary(this: DetailPageLike) {
    const action = this.data.bar.secondaryAction;
    if (action === "cancel") {
      this.setData({ cancelSheet: true, cancelReason: "", cancelError: "" });
      return;
    }
    if (action === "complete") {
      wx.showModal({
        title: "完结这单？",
        content: "完结后资料只读，财务结算按此归档。",
        success: (result) => {
          if (result.confirm) {
            void submitComplete(this);
          }
        },
      });
      return;
    }
    if (action === "reassign") {
      void openReassign(this);
    }
  },

  onCancelReasonInput(this: DetailPageLike, event: WechatMiniprogram.Input) {
    this.setData({ cancelReason: event.detail.value, cancelError: "" });
  },

  onCloseCancelSheet(this: DetailPageLike) {
    if (this.data.cancelSubmitting) {
      return;
    }
    this.setData({ cancelSheet: false });
  },

  async onSubmitCancel(this: DetailPageLike) {
    if (this.data.cancelSubmitting) {
      return;
    }
    const reason = this.data.cancelReason.trim();
    if (reason.length < 2 || reason.length > 200) {
      this.setData({ cancelError: "取消原因需 2–200 字" });
      return;
    }
    this.setData({ cancelSubmitting: true, cancelError: "" });
    try {
      const updated = await request<OrderDetail>(
        `/orders/${encodeURIComponent(this.data.orderId)}/cancel`,
        {
          method: "POST",
          data: { reason },
          idempotencyKey: this.data.cancelKey || createIdempotencyKey(),
        },
      );
      this.setData({ cancelSheet: false, cancelSubmitting: false });
      this.applyOrder(updated);
      wx.showToast({ title: "已取消", icon: "none" });
    } catch (error) {
      this.setData({ cancelSubmitting: false });
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  // ---------- 改派申请 ----------
  onCloseReassignSheet(this: DetailPageLike) {
    if (this.data.reassignSubmitting) {
      return;
    }
    this.setData({ reassignSheet: false });
  },

  onOpenReassignBranch(this: DetailPageLike) {
    this.setData({ reassignBranchPicker: true });
  },

  onCloseReassignBranchPicker(this: DetailPageLike) {
    this.setData({ reassignBranchPicker: false });
  },

  onOpenReassignOfficer(this: DetailPageLike) {
    if (!this.data.reassignBranchId) {
      wx.showToast({ title: "先选目标机构", icon: "none" });
      return;
    }
    this.setData({ reassignOfficerPicker: true });
  },

  onCloseReassignOfficerPicker(this: DetailPageLike) {
    this.setData({ reassignOfficerPicker: false });
  },

  async onReassignBranchSelect(
    this: DetailPageLike,
    event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>,
  ) {
    const { id, name } = event.detail;
    this.setData({
      reassignBranchId: id,
      reassignBranchName: name,
      reassignBranchPicker: false,
      reassignOfficerId: 0,
      reassignOfficerName: "",
      reassignOfficerOptions: [],
      reassignError: "",
    });
    try {
      const options = await loadLoanOfficers(id);
      this.setData({ reassignOfficerOptions: options });
    } catch (error) {
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  onReassignOfficerSelect(
    this: DetailPageLike,
    event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>,
  ) {
    this.setData({
      reassignOfficerId: event.detail.id,
      reassignOfficerName: event.detail.name,
      reassignOfficerPicker: false,
      reassignError: "",
    });
  },

  onReassignReasonInput(this: DetailPageLike, event: WechatMiniprogram.Input) {
    this.setData({ reassignReason: event.detail.value, reassignError: "" });
  },

  async onSubmitReassign(this: DetailPageLike) {
    if (this.data.reassignSubmitting) {
      return;
    }
    const reason = this.data.reassignReason.trim();
    if (!this.data.reassignBranchId || !this.data.reassignOfficerId) {
      this.setData({ reassignError: "请选择目标机构与信贷员" });
      return;
    }
    if (reason.length < 2 || reason.length > 200) {
      this.setData({ reassignError: "改派原因需 2–200 字" });
      return;
    }
    this.setData({ reassignSubmitting: true, reassignError: "" });
    try {
      await request(`/orders/${encodeURIComponent(this.data.orderId)}/reassignments`, {
        method: "POST",
        data: {
          to_branch_id: this.data.reassignBranchId,
          to_officer_id: this.data.reassignOfficerId,
          reason,
        },
        idempotencyKey: this.data.reassignRequestKey || createIdempotencyKey(),
      });
      this.setData({ reassignSheet: false, reassignSubmitting: false });
      wx.showToast({ title: "改派申请已提交", icon: "none" });
      await this.loadPage();
    } catch (error) {
      this.setData({ reassignSubmitting: false });
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },
};

async function openReassign(page: DetailPageLike): Promise<void> {
  page.setData({
    reassignSheet: true,
    reassignBranchId: 0,
    reassignBranchName: "",
    reassignOfficerId: 0,
    reassignOfficerName: "",
    reassignReason: "",
    reassignError: "",
    reassignBranchOptions: [],
    reassignOfficerOptions: [],
    reassignRequestKey: createIdempotencyKey(),
  });
  try {
    const options: OptionItem[] = await loadBranches();
    page.setData({ reassignBranchOptions: options });
  } catch (error) {
    wx.showToast({ title: errorMessage(error), icon: "none" });
  }
}

async function submitComplete(page: DetailPageLike): Promise<void> {
  if (page.data.actionSubmitting) {
    return;
  }
  page.setData({ actionSubmitting: true });
  try {
    const updated = await request<OrderDetail>(
      `/orders/${encodeURIComponent(page.data.orderId)}/complete`,
      { method: "POST", idempotencyKey: page.data.actionKey || createIdempotencyKey() },
    );
    page.applyOrder(updated);
    page.setData({ actionSubmitting: false });
    wx.showToast({ title: "已完结", icon: "none" });
  } catch (error) {
    page.setData({ actionSubmitting: false });
    wx.showToast({ title: errorMessage(error), icon: "none" });
  }
}
