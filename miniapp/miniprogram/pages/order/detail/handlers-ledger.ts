import type { components } from "../../../../types/api";
import { formatYuan, todayISO } from "../../../utils/format";
import {
  createIdempotencyKey,
  errorMessage,
  isApiError,
  request,
} from "../../../utils/request";
import { policyCalcRows, policyFormFromLedger } from "./ledger";
import type { DetailPageLike } from "./page-data";
import type { MerchantLedger, PolicyValues } from "./types";
import { toNumber } from "./view-common";

/** 销售视角 · 商户政策编辑与添加支付事件（032 §5.4/§5.9）。 */

export const ledgerHandlers = {
  onPolicyEdit(this: DetailPageLike) {
    if (!this.data.ledger) {
      return;
    }
    const form = policyFormFromLedger(this.data.ledger);
    const order = this.data.order;
    this.setData({
      policyEditing: true,
      "sections.policy": true,
      policyForm: form,
      policyErrors: {},
      policyCalc: order ? policyCalcRows(order, form) : [],
    });
  },

  onPolicyCancel(this: DetailPageLike) {
    const ledger = this.data.ledger;
    const order = this.data.order;
    this.setData({
      policyEditing: false,
      policyErrors: {},
      policyForm: ledger ? policyFormFromLedger(ledger) : this.data.policyForm,
      policyCalc:
        ledger && order ? policyCalcRows(order, policyFormFromLedger(ledger)) : this.data.policyCalc,
    });
  },

  onPolicyInput(this: DetailPageLike, event: WechatMiniprogram.Input) {
    const field = String((event.currentTarget.dataset as { field?: string }).field || "");
    if (!field) {
      return;
    }
    const form = { ...this.data.policyForm, [field]: event.detail.value } as PolicyValues;
    const order = this.data.order;
    this.setData({
      policyForm: form,
      [`policyErrors.${field}`]: "",
      policyCalc: order ? policyCalcRows(order, form) : this.data.policyCalc,
    });
  },

  onPolicyChip(this: DetailPageLike, event: WechatMiniprogram.TouchEvent) {
    const dataset = event.currentTarget.dataset as {
      field?: string;
      value?: string;
      bool?: string;
    };
    if (!dataset.field) {
      return;
    }
    const form = { ...this.data.policyForm } as PolicyValues;
    if (dataset.field === "stage_enabled") {
      form.stage_enabled = dataset.bool === "1";
    } else if (dataset.field === "special_enabled") {
      form.special_enabled = dataset.bool === "1";
    } else if (dataset.field === "adjust_direction") {
      form.adjust_direction = (dataset.value || "increase") as PolicyValues["adjust_direction"];
    }
    const order = this.data.order;
    this.setData({
      policyForm: form,
      policyCalc: order ? policyCalcRows(order, form) : this.data.policyCalc,
    });
  },

  async onPolicySave(this: DetailPageLike) {
    if (this.data.policySaving || !this.data.ledger) {
      return;
    }
    const form = this.data.policyForm;
    const errors: Record<string, string> = {};
    if (form.points_rate !== "" && !/^\d+(\.\d{1,3})?$/.test(form.points_rate)) {
      errors.points_rate = "点数须为不小于 0 的数字（最多 3 位小数）";
    }
    for (const field of ["stage_amount", "special_amount", "adjust_amount"] as const) {
      const value = form[field];
      if (value !== "" && !/^\d+(\.\d{1,2})?$/.test(value)) {
        errors[field] = "金额须为不小于 0 的数字（最多 2 位小数）";
      }
    }
    if (Object.keys(errors).length > 0) {
      this.setData({ policyErrors: errors });
      return;
    }
    this.setData({ policySaving: true, policyErrors: {} });
    const payload: components["schemas"]["MerchantLedgerUpdate"] = {
      points_rate: form.points_rate || "0",
      stage_enabled: form.stage_enabled,
      stage_amount: form.stage_enabled ? form.stage_amount || "0" : "0",
      special_enabled: form.special_enabled,
      special_amount: form.special_enabled ? form.special_amount || "0" : "0",
      adjust_direction: toNumber(form.adjust_amount) > 0 ? form.adjust_direction : "none",
      adjust_amount: form.adjust_amount || "0",
    };
    try {
      const ledger = await request<MerchantLedger>(
        `/orders/${encodeURIComponent(this.data.orderId)}/merchant-ledger`,
        {
          method: "PUT",
          idempotencyKey: this.data.policyKey,
          data: payload,
        },
      );
      this.setData({ policyEditing: false, policyKey: createIdempotencyKey() });
      this.applyLedger(ledger);
      wx.showToast({ title: "存好了", icon: "none" });
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
        this.setData({ policyErrors: error.fieldErrors });
      }
      wx.showToast({ title: errorMessage(error), icon: "none" });
    } finally {
      this.setData({ policySaving: false });
    }
  },

  onOpenPayment(this: DetailPageLike) {
    if (this.data.paymentDisabled) {
      return;
    }
    const today = todayISO();
    this.setData({
      today,
      paymentSheet: true,
      paymentSubtitle: `${this.data.headerNo} · ${this.data.headerName} · 商户账本`,
      paymentForm: { pay_date: today, amount: "" },
      paymentErrors: {},
      paymentKey: this.data.paymentKey || createIdempotencyKey(),
    });
  },

  onClosePayment(this: DetailPageLike) {
    if (this.data.paymentSubmitting) {
      return;
    }
    this.setData({ paymentSheet: false });
  },

  onPaymentDateChange(this: DetailPageLike, event: WechatMiniprogram.PickerChange) {
    const value = String(event.detail.value);
    if (value > todayISO()) {
      this.setData({ "paymentErrors.pay_date": "日期不能选以后" });
      return;
    }
    this.setData({ "paymentForm.pay_date": value, "paymentErrors.pay_date": "" });
  },

  onPaymentAmountInput(this: DetailPageLike, event: WechatMiniprogram.Input) {
    this.setData({
      "paymentForm.amount": event.detail.value,
      "paymentErrors.amount": "",
    });
  },

  async onSubmitPayment(this: DetailPageLike) {
    if (this.data.paymentSubmitting) {
      return;
    }
    const amount = this.data.paymentForm.amount.trim();
    const errors: Record<string, string> = {};
    const unpaid = this.data.ledger ? toNumber(this.data.ledger.unpaid) : 0;
    if (!amount) {
      errors.amount = "请输入这次付多少";
    } else if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      errors.amount = "金额须大于 0，最多 2 位小数";
    } else if (Number(amount) > unpaid) {
      errors.amount = `这次付多了，还剩 ${formatYuan(unpaid)} 元`;
    }
    if (Object.keys(errors).length > 0) {
      this.setData({ paymentErrors: errors });
      return;
    }
    this.setData({ paymentSubmitting: true, paymentErrors: {} });
    const payload: components["schemas"]["MerchantLedgerPaymentCreate"] = {
      pay_date: this.data.paymentForm.pay_date,
      amount,
    };
    try {
      const ledger = await request<MerchantLedger>(
        `/orders/${encodeURIComponent(this.data.orderId)}/merchant-ledger/payments`,
        {
          method: "POST",
          idempotencyKey: this.data.paymentKey,
          data: payload,
        },
      );
      this.setData({
        paymentSheet: false,
        paymentSubmitting: false,
        paymentKey: createIdempotencyKey(),
      });
      this.applyLedger(ledger);
      wx.showToast({ title: "记好了", icon: "none" });
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
        this.setData({ paymentErrors: error.fieldErrors });
      }
      this.setData({ paymentSubmitting: false });
      wx.showToast({ title: errorMessage(error), icon: "none" });
    }
  },
};
