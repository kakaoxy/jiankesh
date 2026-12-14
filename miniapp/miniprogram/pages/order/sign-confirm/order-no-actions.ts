/** 签单编号建议值与编辑弹层动作（032 §5.14 上限编号手改）。 */
import type { components } from "../../../../types/api";
import { request } from "../../../utils/request";
import { orderNoError } from "./helpers";
import type { SignPageContext } from "./page-context";

type OrderNumberPreview = components["schemas"]["OrderNumberPreview"];

export function openOrderNoSheet(page: SignPageContext): void {
  const draft = page.data.form.orderNo || page.data.suggestedOrderNo;
  const errors = { ...page.data.errors };
  delete errors.order_no;
  page.setData({ orderNoSheet: true, orderNoDraft: draft, errors });
}

export function closeOrderNoSheet(page: SignPageContext): void {
  page.setData({ orderNoSheet: false });
}

export function inputOrderNoDraft(
  page: SignPageContext,
  event: WechatMiniprogram.Input,
): void {
  page.setData({ orderNoDraft: event.detail.value });
}

export function saveOrderNo(page: SignPageContext): void {
  const value = page.data.orderNoDraft.trim().toUpperCase();
  if (value) {
    const message = orderNoError(value, page.data.form.signDate);
    if (message) {
      page.setData({ errors: { ...page.data.errors, order_no: message } });
      return;
    }
  }
  const errors = { ...page.data.errors };
  delete errors.order_no;
  page.setData({ orderNoSheet: false, form: { ...page.data.form, orderNo: value }, errors });
}

export async function refreshOrderNoSuggestion(page: SignPageContext): Promise<void> {
  const form = page.data.form;
  if (!form.signDate) {
    return;
  }
  const expectedMonth = form.signDate.slice(0, 7).replace("-", "");
  const current = form.orderNo.trim();
  if (current && current.slice(2, 8) === expectedMonth) {
    page.setData({ suggestedOrderNo: current });
    return;
  }
  try {
    const preview = await request<OrderNumberPreview>(
      `/orders/next-number?sign_date=${encodeURIComponent(form.signDate)}`,
    );
    const next = preview.order_no;
    const existing = page.data.form.orderNo.trim();
    if (!existing || existing.slice(2, 8) !== expectedMonth) {
      page.setData({
        suggestedOrderNo: next,
        form: { ...page.data.form, orderNo: next },
      });
    } else {
      page.setData({ suggestedOrderNo: next });
    }
  } catch (error) {
    page.setData({ suggestedOrderNo: "" });
  }
}
