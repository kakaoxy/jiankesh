/** 登记批复（032 §5.15）：通过/未通过双分支、默认带申请值、日期范围与幂等提交。 */
import { ensureSession } from "../../../utils/auth";
import { displayName, formatDate, todayISO } from "../../../utils/format";
import { loadBranches, type OptionItem } from "../../../utils/options";
import { canRegisterApproval } from "../../../utils/order";
import { createIdempotencyKey, errorMessage, isApiError, request } from "../../../utils/request";
import {
  APPROVAL_FIELD_IDS,
  DISBURSEMENT_CONDITIONS,
  appliedCommercialText,
  appliedFundText,
  appliedTotalText,
  approvalDateWeekday,
  approvalDefaults,
  approvalTotalText,
  buildApprovalPayload,
  formErrorKey,
  initialApprovalForm,
  validateApprovalForm,
  type ApprovalForm,
  type DisbursementCondition,
  type Order,
} from "./helpers";

// 幂等：请求层按 032 §4.9 携带 Idempotency-Key，同表单重试复用同一键，成功后轮换。
interface PageQuery {
  id?: string;
  key?: string;
}

let leaveTimer: number | null = null;

const PAGE_DATA = {
  orderKey: "",
  loading: true,
  loadError: "",
  blocked: false,
  blockMessage: "",
  order: null as Order | null,
  form: {
    passed: true,
    date: todayISO(),
    bankId: 0,
    bankName: "",
    bankShort: "",
    commercialWan: "",
    fundWan: "0",
    condition: "收件收据放款",
    note: "",
  } as ApprovalForm,
  errors: {} as Record<string, string>,
  submitting: false,
  submitError: "",
  idempotencyKey: "",
  today: todayISO(),
  signDateStart: "2000-01-01",
  branches: [] as OptionItem[],
  bankPicker: false,
  customerNameMasked: "",
  ctxMeta: "",
  appliedTotalText: "",
  appliedCommercialText: "",
  appliedFundText: "",
  approvalTotalText: "0 万",
  dateWeekday: "",
  conditions: DISBURSEMENT_CONDITIONS,
  defaults: { commercialWan: "", fundWan: "0" },
};

Page({
  data: PAGE_DATA,

  onLoad(query: PageQuery) {
    this.setData({
      orderKey: query.id || query.key || "",
      idempotencyKey: createIdempotencyKey(),
    });
    void this.loadOrder();
  },

  onUnload() {
    if (leaveTimer !== null) {
      clearTimeout(leaveTimer);
      leaveTimer = null;
    }
  },

  async loadOrder() {
    if (!this.data.orderKey) {
      this.setData({ loading: false, loadError: "缺少订单参数，请从订单详情进入。" });
      return;
    }
    this.setData({ loading: true, loadError: "", blocked: false });
    try {
      await ensureSession();
      const results = await Promise.allSettled([
        request<Order>(`/orders/${encodeURIComponent(this.data.orderKey)}`),
        loadBranches(),
      ]);
      const orderResult = results[0];
      if (orderResult.status === "rejected") {
        throw orderResult.reason;
      }
      const order = orderResult.value;
      if (!canRegisterApproval(order)) {
        this.setData({
          loading: false,
          order,
          blocked: true,
          blockMessage: "这单当前不能登记批复（仅待登记审批的订单可提交）。",
        });
        return;
      }
      const branches = results[1].status === "fulfilled" ? results[1].value : [];
      const defaults = approvalDefaults(order);
      const form = initialApprovalForm(order, defaults);
      this.setData(
        {
          loading: false,
          order,
          form,
          defaults,
          branches: mergeBranch(branches, form.bankId, form.bankName, form.bankShort),
          customerNameMasked: displayName(order.customer_name),
          ctxMeta: `签单 ${formatDate(order.sign_date)} · ${order.loan_method ?? ""} · 申请 ${appliedTotalText(
            order,
          )} · 业务确认 未发起`,
          appliedTotalText: appliedTotalText(order),
          appliedCommercialText: appliedCommercialText(order),
          appliedFundText: appliedFundText(order),
          approvalTotalText: approvalTotalText(form, order.loan_method),
          dateWeekday: approvalDateWeekday(form.date),
          signDateStart: order.sign_date || "2000-01-01",
        },
      );
    } catch (error) {
      this.setData({ loading: false, loadError: errorMessage(error) });
    }
  },

  refreshDerived() {
    const form = this.data.form;
    const order = this.data.order;
    this.setData({
      approvalTotalText: order ? approvalTotalText(form, order.loan_method) : "0 万",
      dateWeekday: approvalDateWeekday(form.date),
    });
  },

  updateField(field: keyof ApprovalForm, value: string | number | boolean) {
    const form = { ...this.data.form, [field]: value } as ApprovalForm;
    const errorKey = formErrorKey(field);
    const errors = { ...this.data.errors };
    if (errorKey) {
      delete errors[errorKey];
    }
    this.setData({ form, errors }, () => this.refreshDerived());
  },

  onTextInput(event: WechatMiniprogram.Input) {
    const field = event.currentTarget.dataset.field as keyof ApprovalForm | undefined;
    if (!field) {
      return;
    }
    this.updateField(field, event.detail.value);
  },

  onDateChange(event: WechatMiniprogram.PickerChange) {
    const value = String(event.detail.value);
    const errors = { ...this.data.errors };
    delete errors.approval_date;
    this.setData({ form: { ...this.data.form, date: value }, errors }, () => this.refreshDerived());
  },

  onResultTap(event: WechatMiniprogram.TouchEvent) {
    const passed = event.currentTarget.dataset.passed === "1";
    const defaults = this.data.defaults;
    const errors = { ...this.data.errors };
    delete errors.approval_bank_branch_id;
    delete errors.approval_commercial_amount;
    delete errors.approval_fund_amount;
    delete errors.approval_amount;
    delete errors.disbursement_condition;
    this.setData(
      {
        form: {
          ...this.data.form,
          passed,
          commercialWan: passed ? defaults.commercialWan : "0",
          fundWan: passed ? defaults.fundWan : "0",
        },
        errors,
      },
      () => this.refreshDerived(),
    );
  },

  onConditionTap(event: WechatMiniprogram.TouchEvent) {
    const value = event.currentTarget.dataset.value as DisbursementCondition | undefined;
    if (!value) {
      return;
    }
    const errors = { ...this.data.errors };
    delete errors.disbursement_condition;
    this.setData({ form: { ...this.data.form, condition: value }, errors });
  },

  openBankPicker() {
    this.setData({ bankPicker: true });
    loadBranches()
      .then((branches) =>
        this.setData({
          branches: mergeBranch(
            branches,
            this.data.form.bankId,
            this.data.form.bankName,
            this.data.form.bankShort,
          ),
        }),
      )
      .catch(() => undefined);
  },
  closeBankPicker() {
    this.setData({ bankPicker: false });
  },
  onBankSelect(
    event: WechatMiniprogram.CustomEvent<{ id: number; name: string; item: OptionItem }>,
  ) {
    const item = event.detail.item;
    const short = item && item.sub ? item.sub.split(" · ")[0] : "";
    this.setData({
      bankPicker: false,
      form: {
        ...this.data.form,
        bankId: event.detail.id,
        bankName: event.detail.name,
        bankShort: short,
      },
      errors: { ...this.data.errors, approval_bank_branch_id: "" },
    });
  },

  focusFirstError(errors: Record<string, string>) {
    const first = Object.keys(APPROVAL_FIELD_IDS).find((key) => errors[key]);
    if (!first) {
      return;
    }
    const id = APPROVAL_FIELD_IDS[first];
    setTimeout(() => {
      const query = wx.createSelectorQuery();
      query.select(`#${id}`).boundingClientRect();
      query.selectViewport().scrollOffset();
      query.exec((res: WechatMiniprogram.IAnyObject[]) => {
        const rect = res[0] as { top?: number } | null;
        const scroll = res[1] as { scrollTop?: number } | null;
        if (!rect || !scroll || typeof rect.top !== "number") {
          return;
        }
        wx.pageScrollTo({
          scrollTop: Math.max(0, (scroll.scrollTop || 0) + rect.top - 80),
          duration: 200,
        });
      });
    }, 60);
  },

  async onSubmit() {
    if (this.data.submitting) {
      return;
    }
    const order = this.data.order;
    if (!order) {
      return;
    }
    const errors = validateApprovalForm(this.data.form, order);
    this.setData({ errors, submitError: "" });
    if (Object.keys(errors).length > 0) {
      this.focusFirstError(errors);
      return;
    }
    this.setData({ submitting: true });
    try {
      const payload = buildApprovalPayload(this.data.form, order);
      const response = await request<Order>(`/orders/${order.id}/approval`, {
        method: "POST",
        data: payload,
        idempotencyKey: this.data.idempotencyKey,
      });
      this.setData({ submitting: false });
      wx.showToast({ title: "批复登记好了", icon: "success", duration: 2000 });
      leaveTimer = setTimeout(() => this.leaveToDetail(response.id), 800) as unknown as number;
    } catch (error) {
      const mapped: Record<string, string> = {};
      let unmapped = false;
      const aliases: Record<string, string> = {
        approval_bank_name: "approval_bank_branch_id",
        loan_amount: "approval_amount",
        commercial_loan_amount: "approval_commercial_amount",
        fund_loan_amount: "approval_fund_amount",
      };
      if (isApiError(error)) {
        for (const entry of Object.entries(error.fieldErrors || {})) {
          const key = aliases[entry[0]] || entry[0];
          if (APPROVAL_FIELD_IDS[key]) {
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
        this.focusFirstError(mapped);
      } else {
        wx.showToast({ title: errorMessage(error), icon: "none" });
      }
    }
  },

  onCancel() {
    wx.reLaunch({ url: "/pages/ops/index/index" });
  },

  leaveToDetail(orderId: number) {
    const pages = getCurrentPages();
    const previous = pages.length > 1 ? pages[pages.length - 2] : null;
    if (previous && previous.route && previous.route.indexOf("pages/order/detail") >= 0) {
      wx.navigateBack();
      return;
    }
    wx.redirectTo({ url: `/pages/order/detail/index?id=${orderId}&mode=ops` });
  },
});

function mergeBranch(
  options: OptionItem[],
  id: number,
  name: string,
  short: string,
): OptionItem[] {
  if (!id || !name) {
    return options;
  }
  if (options.some((item) => item.id === id)) {
    return options;
  }
  const head: OptionItem = { id, name, sub: short };
  return [head].concat(options);
}
