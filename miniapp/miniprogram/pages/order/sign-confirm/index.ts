/** 签单确认（032 §5.14）：只做页面编排，字段/政策/选择器动作拆到同目录模块。 */
import { weekdayLabel } from "../../../utils/format";
import { goAfterStageAction } from "../../../utils/order";
import { createIdempotencyKey, errorMessage, isApiError, request } from "../../../utils/request";
import { focusSignError } from "./focus";
import {
  buildSignPayload,
  formErrorKey,
  SIGN_FIELD_IDS,
  loanTotalText,
  supervisionEcho,
  validateSignForm,
  type LoanMethod,
  type SignForm,
} from "./helpers";
import { loadSignOrder } from "./loader";
import type { SignPageContext } from "./page-context";
import {
  closeOrderNoSheet,
  inputOrderNoDraft,
  openOrderNoSheet,
  refreshOrderNoSuggestion,
  saveOrderNo,
} from "./order-no-actions";
import {
  closeAgentPicker,
  closeBranchPicker,
  closeOfficerPicker,
  closeStorePicker,
  openAgentPicker,
  openBranchPicker,
  openOfficerPicker,
  openStorePicker,
  selectAgent,
  selectBranch,
  selectOfficer,
  selectStore,
} from "./pickers";
import { applyPolicyView, clearPolicyTimer, schedulePolicyResolve } from "./policy-actions";
import { PAGE_DATA } from "./state";
import type { Order } from "./types";

// 幂等：请求层按 032 §4.9 携带 Idempotency-Key，同表单重试复用同一键，成功后轮换。
interface PageQuery {
  id?: string;
  key?: string;
}

let leaveTimer: number | null = null;

Page({
  data: PAGE_DATA,

  onLoad(query: PageQuery) {
    this.setData({
      orderKey: query.id || query.key || "",
      idempotencyKey: createIdempotencyKey(),
    });
    void loadSignOrder(this as SignPageContext);
  },

  onUnload() {
    clearPolicyTimer();
    if (leaveTimer !== null) {
      clearTimeout(leaveTimer);
      leaveTimer = null;
    }
  },

  loadOrder() {
    void loadSignOrder(this as SignPageContext);
  },

  refreshDerived() {
    const form = this.data.form;
    this.setData({
      signWeekday: weekdayLabel(form.signDate),
      loanTotalText: loanTotalText(form),
      supervisionEcho: supervisionEcho(form),
    });
  },

  updateField(field: keyof SignForm, value: string | number | boolean) {
    const form = { ...this.data.form, [field]: value } as SignForm;
    const errorKey = formErrorKey(field);
    const errors = { ...this.data.errors };
    if (errorKey) {
      delete errors[errorKey];
    }
    this.setData({ form, errors }, () => this.refreshDerived());
  },

  onTextInput(event: WechatMiniprogram.Input) {
    const field = event.currentTarget.dataset.field as keyof SignForm | undefined;
    if (!field) {
      return;
    }
    const value =
      field === "customerIdCard" ? event.detail.value.toUpperCase() : event.detail.value;
    this.updateField(field, value);
    if (field === "commercialWan" || field === "fundWan") {
      schedulePolicyResolve(this as SignPageContext);
    }
  },

  onDateChange(event: WechatMiniprogram.PickerChange) {
    const value = String(event.detail.value);
    const errors = { ...this.data.errors };
    delete errors.sign_date;
    this.setData({ form: { ...this.data.form, signDate: value }, errors }, () => {
      this.refreshDerived();
      void refreshOrderNoSuggestion(this as SignPageContext);
      schedulePolicyResolve(this as SignPageContext);
    });
  },

  onLoanMethodTap(event: WechatMiniprogram.TouchEvent) {
    const method = event.currentTarget.dataset.method as LoanMethod | undefined;
    if (!method) {
      return;
    }
    let form = { ...this.data.form, loanMethod: method };
    if (method === "商贷") {
      form = { ...form, fundWan: "0" };
    } else if (method === "公积金") {
      form = { ...form, commercialWan: "0" };
    }
    const errors = { ...this.data.errors };
    delete errors.loan_method;
    delete errors.commercial_loan_amount;
    delete errors.fund_loan_amount;
    delete errors.loan_amount;
    this.setData({ form, errors }, () => {
      this.refreshDerived();
      schedulePolicyResolve(this as SignPageContext);
    });
  },

  onLoanCountTap(event: WechatMiniprogram.TouchEvent) {
    const value = event.currentTarget.dataset.value as "首套" | "二套" | undefined;
    if (value) {
      this.updateField("loanCount", value);
    }
  },

  onSupervisionTap(event: WechatMiniprogram.TouchEvent) {
    const value = event.currentTarget.dataset.value as string | undefined;
    if (!value) {
      return;
    }
    const needsAgency = value === "纯监管" || value === "带押过户";
    const errors = { ...this.data.errors };
    delete errors.supervision;
    delete errors.supervision_agency;
    delete errors.supervision_agency_name;
    this.setData(
      {
        form: {
          ...this.data.form,
          supervision: value,
          agency: needsAgency ? this.data.form.agency : "",
          agencyName: needsAgency ? this.data.form.agencyName : "",
        },
        errors,
      },
      () => this.refreshDerived(),
    );
  },

  onAgencyTap(event: WechatMiniprogram.TouchEvent) {
    const value = event.currentTarget.dataset.value as string | undefined;
    if (!value) {
      return;
    }
    const errors = { ...this.data.errors };
    delete errors.supervision_agency;
    if (value !== "其他") {
      delete errors.supervision_agency_name;
    }
    this.setData(
      {
        form: {
          ...this.data.form,
          agency: value,
          agencyName: value === "其他" ? this.data.form.agencyName : "",
        },
        errors,
      },
      () => this.refreshDerived(),
    );
  },

  onMarriageTap(event: WechatMiniprogram.TouchEvent) {
    const value = event.currentTarget.dataset.value as string | undefined;
    if (value) {
      this.updateField("marriage", this.data.form.marriage === value ? "" : value);
    }
  },

  onWorkTap(event: WechatMiniprogram.TouchEvent) {
    const value = event.currentTarget.dataset.value as string | undefined;
    if (value) {
      this.updateField("workType", value);
    }
  },

  onCostToggle(event: WechatMiniprogram.TouchEvent) {
    const value = event.currentTarget.dataset.value as string | undefined;
    if (!value) {
      return;
    }
    const errors = { ...this.data.errors };
    delete errors.cost_amount;
    this.setData({ form: { ...this.data.form, costIncurred: value === "yes" }, errors });
  },

  onSideTap(event: WechatMiniprogram.TouchEvent) {
    const side = event.currentTarget.dataset.side as "pub" | "pri" | undefined;
    if (!side) {
      return;
    }
    if (side === "pub" && !this.data.policyView.pubAvailable) {
      return;
    }
    if (side === "pri" && !this.data.policyView.priAvailable) {
      return;
    }
    const errors = { ...this.data.errors };
    delete errors.sales_policy_side;
    this.setData(
      {
        form: {
          ...this.data.form,
          side,
          pubSubsidy: side === "pub" ? this.data.form.pubSubsidy : false,
        },
        errors,
      },
      () => applyPolicyView(this as SignPageContext),
    );
  },

  onSubsidyToggle() {
    if (!this.data.policyView.subsidyAvailable) {
      return;
    }
    this.setData(
      { form: { ...this.data.form, pubSubsidy: !this.data.form.pubSubsidy } },
      () => applyPolicyView(this as SignPageContext),
    );
  },

  onStageToggle() {
    if (!this.data.policyView.stageAvailable) {
      return;
    }
    this.setData(
      { form: { ...this.data.form, stageApplied: !this.data.form.stageApplied } },
      () => applyPolicyView(this as SignPageContext),
    );
  },

  onSpecialToggle() {
    if (!this.data.policyView.specialAvailable) {
      return;
    }
    this.setData(
      { form: { ...this.data.form, specialApplied: !this.data.form.specialApplied } },
      () => applyPolicyView(this as SignPageContext),
    );
  },

  openStorePicker() {
    openStorePicker(this as SignPageContext);
  },
  closeStorePicker() {
    closeStorePicker(this as SignPageContext);
  },
  onStoreSelect(event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>) {
    selectStore(this as SignPageContext, event);
  },
  openAgentPicker() {
    openAgentPicker(this as SignPageContext);
  },
  closeAgentPicker() {
    closeAgentPicker(this as SignPageContext);
  },
  onAgentSelect(event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>) {
    selectAgent(this as SignPageContext, event);
  },
  openBranchPicker() {
    openBranchPicker(this as SignPageContext);
  },
  closeBranchPicker() {
    closeBranchPicker(this as SignPageContext);
  },
  onBranchSelect(event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>) {
    selectBranch(this as SignPageContext, event);
  },
  openOfficerPicker() {
    openOfficerPicker(this as SignPageContext);
  },
  closeOfficerPicker() {
    closeOfficerPicker(this as SignPageContext);
  },
  onOfficerSelect(
    event: WechatMiniprogram.CustomEvent<{
      id: number;
      name: string;
      item: { id: number; name: string; sub?: string };
    }>,
  ) {
    selectOfficer(this as SignPageContext, event);
  },

  openOrderNoSheet() {
    openOrderNoSheet(this as SignPageContext);
  },
  closeOrderNoSheet() {
    closeOrderNoSheet(this as SignPageContext);
  },
  onOrderNoDraftInput(event: WechatMiniprogram.Input) {
    inputOrderNoDraft(this as SignPageContext, event);
  },
  saveOrderNo() {
    saveOrderNo(this as SignPageContext);
  },

  async onSubmit() {
    if (this.data.submitting) {
      return;
    }
    const order = this.data.order;
    if (!order) {
      return;
    }
    const errors = validateSignForm(this.data.form, order, this.data.policyView);
    this.setData({ errors, submitError: "" });
    if (Object.keys(errors).length > 0) {
      focusSignError(errors);
      return;
    }
    this.setData({ submitting: true });
    try {
      const payload = buildSignPayload(this.data.form, order, this.data.policyState);
      const response = await request<Order>(`/orders/${order.id}/sign-confirm`, {
        method: "POST",
        data: payload,
        idempotencyKey: this.data.idempotencyKey,
      });
      this.setData({ submitting: false });
      wx.showToast({
        title: `签单好了，编号 ${response.order_no || ""}`,
        icon: "none",
        duration: 2500,
      });
      // 038：签单成功直接进登记批复页，不再退回详情/当前页。
      leaveTimer = setTimeout(
        () => goAfterStageAction("sign-confirm", response, "ops"),
        900,
      ) as unknown as number;
    } catch (error) {
      const mapped: Record<string, string> = {};
      let unmapped = false;
      if (isApiError(error)) {
        for (const entry of Object.entries(error.fieldErrors || {})) {
          const key = entry[0] === "has_cost" ? "cost_amount" : entry[0];
          if (SIGN_FIELD_IDS[key]) {
            mapped[key] = entry[1];
          } else {
            unmapped = true;
          }
        }
      }
      this.setData({
        submitting: false,
        submitError:
          unmapped || Object.keys(mapped).length === 0 ? errorMessage(error) : "",
        errors: { ...this.data.errors, ...mapped },
      });
      if (Object.keys(mapped).length > 0) {
        focusSignError(mapped);
      } else {
        wx.showToast({ title: errorMessage(error), icon: "none" });
      }
    }
  },
});
