import { buildDispatchCopyText } from "../../../utils/dispatch-copy";
import { yuanToWanInput } from "../../../utils/format";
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
  /** 039：派单状态的订单详情也支持一键复制（与派单页同一份模板）。 */
  onCopyOrderInfo(this: DetailPageLike) {
    const order = this.data.order;
    if (!order) {
      return;
    }
    const text = buildDispatchCopyText({
      address: order.appointment_address || order.sign_address || "",
      contactName: order.contact_name || order.agent_name || "",
      contactPhone: order.contact_phone || "",
      appointmentDate: order.appointment_date || "",
      appointmentTime: order.appointment_time || "",
      contractYuan: order.contract_amount,
      loanMethod: order.loan_method || "",
      commercialWan: yuanToWanInput(order.commercial_loan_amount ?? order.loan_amount),
      fundWan: yuanToWanInput(order.fund_loan_amount ?? order.loan_amount),
      marriage: order.marriage,
      bankShort: order.intention_bank_short || order.bank_short_name || "",
      note: order.special_note,
    });
    wx.setClipboardData({
      data: text,
      fail: () => wx.showToast({ title: "复制失败，请重试", icon: "none" }),
    });
  },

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
