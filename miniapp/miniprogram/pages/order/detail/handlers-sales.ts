import type { components } from "../../../../types/api";
import { canAccessOpsWorkbench, getCachedUser } from "../../../utils/auth";
import { wanToYuan } from "../../../utils/format";
import {
  createIdempotencyKey,
  downloadFile,
  errorMessage,
  isApiError,
  request,
} from "../../../utils/request";
import type { DetailPageLike } from "./page-data";
import type { OrderDetail } from "./types";
import { toNumber } from "./view-common";

/** 销售视角 · 买房情况 / 客户与资料 / 附件预览事件（032 §5.4）。 */

export const salesHandlers = {
  onHouseInput(this: DetailPageLike, event: WechatMiniprogram.Input) {
    const field = String((event.currentTarget.dataset as { field?: string }).field || "");
    if (!field) {
      return;
    }
    this.setData({
      [`houseForm.${field}`]: event.detail.value,
      [`houseErrors.${field}`]: "",
    });
  },

  onHouseChip(this: DetailPageLike, event: WechatMiniprogram.TouchEvent) {
    const dataset = event.currentTarget.dataset as { field?: string; value?: string };
    if (!dataset.field || !dataset.value) {
      return;
    }
    const updates: Record<string, string> = { [`houseForm.${dataset.field}`]: dataset.value };
    if (dataset.field === "supervision") {
      if (dataset.value !== "纯监管" && dataset.value !== "带押过户") {
        updates["houseForm.supervision_agency"] = "";
        updates["houseForm.supervision_agency_name"] = "";
      }
    }
    if (dataset.field === "supervision_agency" && dataset.value !== "其他") {
      updates["houseForm.supervision_agency_name"] = "";
    }
    this.setData(updates);
  },

  async onSaveHouse(this: DetailPageLike) {
    if (this.data.houseSaving) {
      return;
    }
    const form = this.data.houseForm;
    const order = this.data.order;
    if (!order) {
      return;
    }
    const errors: Record<string, string> = {};
    if (form.contract_wan !== "") {
      if (!/^\d+(\.\d{1,2})?$/.test(form.contract_wan) || Number(form.contract_wan) <= 0) {
        errors.contract_wan = "合同价须大于 0";
      } else if (toNumber(order.loan_amount) > Number(wanToYuan(form.contract_wan))) {
        errors.contract_wan = "按揭金额不能大于合同价";
      }
    }
    if (form.supervision === "纯监管" || form.supervision === "带押过户") {
      if (!form.supervision_agency) {
        errors.supervision_agency = "请选择过户公司";
      } else if (form.supervision_agency === "其他" && !form.supervision_agency_name.trim()) {
        errors.supervision_agency_name = "请填写过户公司名称";
      }
    }
    if (Object.keys(errors).length > 0) {
      this.setData({ houseErrors: errors });
      return;
    }
    this.setData({ houseSaving: true, houseErrors: {} });
    const payload: components["schemas"]["OrderSalesFieldsUpdate"] = {
      contract_amount: form.contract_wan ? wanToYuan(form.contract_wan) : null,
      loan_count: form.loan_count || null,
      multi_child: form.multi_child === "是",
      supervision: form.supervision || null,
      supervision_agency:
        form.supervision === "纯监管" || form.supervision === "带押过户"
          ? form.supervision_agency || null
          : null,
      supervision_agency_name:
        form.supervision_agency === "其他" ? form.supervision_agency_name.trim() || null : null,
    };
    try {
      const updated = await request<OrderDetail>(
        `/orders/${encodeURIComponent(this.data.orderId)}/sales-fields`,
        {
          method: "PATCH",
          idempotencyKey: this.data.houseKey,
          data: payload,
        },
      );
      this.applyOrder(updated);
      this.setData({ houseKey: createIdempotencyKey() });
      wx.showToast({ title: "存好了", icon: "none" });
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
        const fieldErrors = { ...error.fieldErrors };
        // 后端把「按揭金额不能大于合同价」挂在 loan_amount 上，页面对应合同价字段。
        if (fieldErrors.loan_amount) {
          fieldErrors.contract_wan = fieldErrors.loan_amount;
        }
        this.setData({ houseErrors: fieldErrors });
      }
      wx.showToast({ title: errorMessage(error), icon: "none" });
    } finally {
      this.setData({ houseSaving: false });
    }
  },

  onCustomerInput(this: DetailPageLike, event: WechatMiniprogram.Input) {
    const field = String((event.currentTarget.dataset as { field?: string }).field || "");
    if (!field || (field === "customer_id_card" && this.data.customerIdLocked)) {
      return;
    }
    this.setData({
      [`customerForm.${field}`]: event.detail.value,
      [`customerErrors.${field}`]: "",
    });
  },

  onCustomerChip(this: DetailPageLike, event: WechatMiniprogram.TouchEvent) {
    const dataset = event.currentTarget.dataset as { field?: string; value?: string };
    if (!dataset.field || !dataset.value) {
      return;
    }
    this.setData({ [`customerForm.${dataset.field}`]: dataset.value });
  },

  async onSaveCustomer(this: DetailPageLike) {
    if (this.data.customerSaving || !this.data.order) {
      return;
    }
    const form = this.data.customerForm;
    const errors: Record<string, string> = {};
    const name = form.customer_name.trim();
    if (name && (name.length < 2 || name.length > 50)) {
      errors.customer_name = "姓名长度须为 2–50 个字符";
    }
    const phone = form.customer_phone.replace(/[\s-]/g, "").trim();
    if (phone && !/^(?:\d{3,4}-?)?\d{7,8}$|^1\d{10}$|^\d{3}\*{4}\d{4}$/.test(phone)) {
      errors.customer_phone = "请输入正确的手机号或固话";
    }
    this.setData({ customerSaving: true, customerErrors: {} });
    const masked = (value: string) => value.indexOf("*") >= 0;
    const payload: components["schemas"]["OrderSalesFieldsUpdate"] = {
      ...(masked(name) ? {} : { customer_name: name || null }),
      ...(masked(phone) ? {} : { customer_phone: phone || null }),
      ...(this.data.customerIdLocked || masked(form.customer_id_card)
        ? {}
        : { customer_id_card: form.customer_id_card.trim() || null }),
      marriage: form.marriage || null,
      work_type: form.work_type || null,
    };
    try {
      const updated = await request<OrderDetail>(
        `/orders/${encodeURIComponent(this.data.orderId)}/sales-fields`,
        {
          method: "PATCH",
          idempotencyKey: this.data.customerKey,
          data: payload,
        },
      );
      this.applyOrder(updated);
      this.setData({ customerKey: createIdempotencyKey() });
      wx.showToast({ title: "存好了", icon: "none" });
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
        this.setData({ customerErrors: error.fieldErrors });
      }
      wx.showToast({ title: errorMessage(error), icon: "none" });
    } finally {
      this.setData({ customerSaving: false });
    }
  },

  async onAttachmentTap(this: DetailPageLike, event: WechatMiniprogram.TouchEvent) {
    const attachmentId = Number((event.currentTarget.dataset as { id?: number }).id || 0);
    const order = this.data.order;
    if (!attachmentId || !order) {
      return;
    }
    const attachment = (order.attachments || []).find((item) => item.id === attachmentId);
    if (!attachment) {
      return;
    }
    wx.showLoading({ title: "加载中…", mask: true });
    try {
      const path = attachment.download_url.replace(/^\/api\/v1/, "");
      const filePath = await downloadFile(`${path}?inline=1`);
      wx.hideLoading();
      if (attachment.content_type.indexOf("image") >= 0) {
        wx.previewImage({ current: filePath, urls: [filePath] });
        return;
      }
      wx.openDocument({
        filePath,
        fileType: attachment.content_type.indexOf("pdf") >= 0 ? "pdf" : undefined,
      });
    } catch (error) {
      wx.hideLoading();
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },

  onEmptyUploadTap(this: DetailPageLike) {
    wx.showToast({ title: "报单资料去派单页补", icon: "none" });
    if (canAccessOpsWorkbench(getCachedUser())) {
      setTimeout(() => {
        wx.navigateTo({
          url: `/pages/order/detail/index?id=${encodeURIComponent(this.data.orderId)}&mode=ops`,
        });
      }, 600);
    }
  },
};
