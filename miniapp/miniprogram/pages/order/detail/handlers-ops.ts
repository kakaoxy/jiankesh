import { createIdempotencyKey, errorMessage, request } from "../../../utils/request";
import type { DetailPageLike } from "./page-data";
import type { OrderDetail } from "./types";

/** 跟单视角 · 改派待审条审批事件（032 §5.12-7 / §5.18.2）。 */

async function submitReassignmentReview(
  page: DetailPageLike,
  approve: boolean,
  note: string,
): Promise<void> {
  const reassignment = page.data.reassignment;
  if (!reassignment || page.data.rejectSubmitting) {
    return;
  }
  page.setData({ rejectSubmitting: true });
  try {
    const updated = await request<OrderDetail>(
      `/orders/${encodeURIComponent(page.data.orderId)}/reassignments/${reassignment.id}/${
        approve ? "approve" : "reject"
      }`,
      {
        method: "POST",
        idempotencyKey: page.data.reassignKey,
        data: { note: note || null },
      },
    );
    page.applyOrder(updated);
    page.setData({
      rejectSheet: false,
      reassignKey: createIdempotencyKey(),
    });
    wx.showToast({ title: approve ? "已改派" : "已驳回", icon: "none" });
  } catch (error) {
    wx.showToast({ title: errorMessage(error), icon: "none" });
  } finally {
    page.setData({ rejectSubmitting: false });
  }
}

export const opsHandlers = {
  /** 报单资料展开/收起（038：跟单详情可看全部报单文件）。 */
  onToggleOpsFiles(this: DetailPageLike) {
    this.setData({ opsFilesOpen: !this.data.opsFilesOpen });
  },

  onApproveReassignment(this: DetailPageLike) {
    const reassignment = this.data.reassignment;
    if (!reassignment) {
      return;
    }
    wx.showModal({
      title: "通过这次改派？",
      content: `改到 ${reassignment.branchName} · ${reassignment.officerName}`,
      success: (result) => {
        if (result.confirm) {
          void submitReassignmentReview(this, true, "");
        }
      },
    });
  },

  onOpenRejectSheet(this: DetailPageLike) {
    this.setData({ rejectSheet: true, rejectNote: "" });
  },

  onCloseRejectSheet(this: DetailPageLike) {
    if (this.data.rejectSubmitting) {
      return;
    }
    this.setData({ rejectSheet: false });
  },

  onRejectNoteInput(this: DetailPageLike, event: WechatMiniprogram.Input) {
    this.setData({ rejectNote: event.detail.value });
  },

  onConfirmReject(this: DetailPageLike) {
    void submitReassignmentReview(this, false, this.data.rejectNote.trim());
  },
};
