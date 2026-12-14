/** 新建报单提交（032 §5.3/§4.9）：本地校验 → OrderCreate → 顺序上传资料 → 跳详情。 */
import { request, errorMessage, isApiError } from "../../../utils/request";
import {
  attachmentStats,
  buildOrderCreate,
  mapApiFieldErrors,
  validateNewOrder,
  FIELD_GROUP,
  FIELD_SELECTOR,
  type AttachmentSlotDraft,
  type FormErrors,
  type NewOrderForm,
} from "./helpers";
import type { components } from "../../../../types/api";

type Order = components["schemas"]["OrderResponse"];
type MerchantLedgerUpdate = components["schemas"]["MerchantLedgerUpdate"];

/** 新建页商户政策选填组 → 商户账本接口（§6.2 仅点数+方向雏形；金额/阶段/特别按默认 0）。 */
function buildLedgerUpdate(form: NewOrderForm): MerchantLedgerUpdate | null {
  const touched =
    form.merchant_points.trim() !== "" ||
    form.merchant_stage ||
    form.merchant_special ||
    form.merchant_adjust_amount.trim() !== "";
  if (!touched) {
    return null;
  }
  return {
    points_rate: form.merchant_points.trim() || "0",
    stage_enabled: form.merchant_stage,
    stage_amount: "0",
    special_enabled: form.merchant_special,
    special_amount: "0",
    adjust_direction: form.merchant_adjust_amount.trim()
      ? form.merchant_adjust_direction
      : "none",
    adjust_amount: form.merchant_adjust_amount.trim() || "0",
  };
}

export interface SubmitPage {
  data: {
    form: NewOrderForm;
    canAttach: boolean;
    attachments: AttachmentSlotDraft[];
    submitKey: string;
  };
  setData(patch: Record<string, unknown>): void;
  uploadAllAttachments(orderId: number): Promise<number>;
  /** 提交成功后的延时跳转句柄：页面卸载时清掉，避免把用户从别的页面拽走。 */
  submitTimer?: ReturnType<typeof setTimeout>;
}

const NEW_ORDER_ROUTE = "pages/order/new/index";

/** 页面卸载时调用：取消待执行的跳转，并复位提交态。 */
export function clearSubmitTimer(page: SubmitPage): void {
  if (page.submitTimer !== undefined) {
    clearTimeout(page.submitTimer);
    page.submitTimer = undefined;
  }
}

export function focusFirstError(page: { setData(patch: Record<string, unknown>): void }, errors: FormErrors): void {
  const first = Object.keys(errors)[0];
  if (!first) {
    return;
  }
  const group = FIELD_GROUP[first];
  if (group) {
    page.setData({ [`openGroups.${group}`]: true });
  }
  const selector = `#${FIELD_SELECTOR[first] || "new-store"}`;
  wx.nextTick(() => {
    wx.pageScrollTo({ selector, offsetTop: -120, duration: 220, fail: () => undefined });
  });
}

export async function submitOrder(page: SubmitPage): Promise<void> {
  const errors = validateNewOrder(
    page.data.form,
    page.data.canAttach,
    attachmentStats(page.data.attachments).files > 0,
  );
  page.setData({ errors, submitError: "" });
  if (Object.keys(errors).length > 0) {
    focusFirstError(page, errors);
    wx.showToast({ title: "还有必填项未完成", icon: "none" });
    return;
  }
  if (!page.data.form.store_id) {
    return;
  }
  page.setData({ submitting: true });
  try {
    const created = await request<Order>("/orders", {
      method: "POST",
      data: buildOrderCreate(page.data.form),
      idempotencyKey: page.data.submitKey,
    });
    let ledgerFailed = false;
    const ledger = buildLedgerUpdate(page.data.form);
    if (ledger) {
      try {
        await request(`/orders/${created.id}/merchant-ledger`, {
          method: "PUT",
          data: ledger,
          idempotencyKey: page.data.submitKey,
        });
      } catch {
        ledgerFailed = true;
      }
    }
    const failed = await page.uploadAllAttachments(created.id);
    const warnings: string[] = [];
    if (failed > 0) {
      warnings.push(`${failed} 份资料没传上`);
    }
    if (ledgerFailed) {
      warnings.push("商户政策没存上，详情里可补");
    }
    const message = warnings.length > 0 ? `报单已提交，${warnings.join("，")}` : "提交成功";
    wx.showToast({ title: message, icon: "none", duration: 1800 });
    const highlight = failed > 0 ? "&highlight=dispatch-attachments" : "";
    clearSubmitTimer(page);
    page.submitTimer = setTimeout(() => {
      page.submitTimer = undefined;
      // 用户可能在 900ms 内返回列表：只在仍停留在本页时才跳转。
      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      if (!current || current.route !== NEW_ORDER_ROUTE) {
        return;
      }
      wx.redirectTo({
        url: `/pages/order/detail/index?id=${created.id}&mode=sales${highlight}`,
        fail: () => {
          // 单已创建：跳转失败也要解锁页面，避免按钮永久停在「提交中…」。
          page.setData({ submitting: false });
          wx.showToast({
            title: "报单已提交，请到订单列表查看",
            icon: "none",
            duration: 2500,
          });
        },
      });
    }, 900);
  } catch (error) {
    page.setData({ submitting: false });
    if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
      const mapped = mapApiFieldErrors(error.fieldErrors);
      page.setData({ errors: mapped });
      focusFirstError(page, mapped);
      wx.showToast({ title: "请检查表单填写", icon: "none" });
      return;
    }
    const message = errorMessage(error);
    page.setData({ submitError: message });
    wx.showToast({ title: message, icon: "none" });
  }
}
