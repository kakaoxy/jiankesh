/** 登记放款（032 §5.16）：默认带审批金额可改、核对勾选前禁止提交、差额弱提示、幂等。 */
import { ensureSession, hasPermission } from "../../../utils/auth";
import { displayName, formatDate, todayISO } from "../../../utils/format";
import { canRegisterDisbursement, goAfterStageAction } from "../../../utils/order";
import { createIdempotencyKey, errorMessage, isApiError, request } from "../../../utils/request";
import {
  DISBURSEMENT_FIELD_IDS,
  approvalCommercialText,
  approvalFundText,
  approvalTotalText,
  buildDisbursementPayload,
  disbursementDateWeekday,
  disbursementTotalText,
  initialDisbursementForm,
  mismatchText,
  validateDisbursementForm,
  type DisbursementForm,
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
    date: todayISO(),
    commercialWan: "",
    fundWan: "0",
    note: "",
    checked: false,
  } as DisbursementForm,
  errors: {} as Record<string, string>,
  submitting: false,
  submitError: "",
  idempotencyKey: "",
  today: todayISO(),
  approvalDateStart: "2000-01-01",
  customerNameMasked: "",
  ctxMeta: "",
  approvalCommercialText: "—",
  approvalFundText: "—",
  approvalTotalText: "—",
  totalText: "0 万",
  diffText: "",
  dateWeekday: "",
  submitDisabled: true,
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
      const user = await ensureSession();
      if (!hasPermission(user, "order.case.update")) {
        this.setData({
          loading: false,
          blocked: true,
          blockMessage: "仅具备跟单办理权限的人员可以登记放款。",
        });
        return;
      }
      const order = await request<Order>(
        `/orders/${encodeURIComponent(this.data.orderKey)}?scope=ops`,
      );
      if (!canRegisterDisbursement(order)) {
        this.setData({
          loading: false,
          order,
          blocked: true,
          blockMessage: "这单当前不能登记放款（需审批通过且无待审改派）。",
        });
        return;
      }
      const form = initialDisbursementForm(order);
      this.setData(
        {
          loading: false,
          order,
          form,
          customerNameMasked: displayName(order.customer_name),
          ctxMeta: `审批 ${formatDate(order.approval_date)} · ${order.loan_method ?? ""} · 放款条件 ${
            order.disbursement_condition || "—"
          }`,
          approvalCommercialText: approvalCommercialText(order),
          approvalFundText: approvalFundText(order),
          approvalTotalText: approvalTotalText(order),
          totalText: disbursementTotalText(form, order.loan_method),
          diffText: mismatchText(order, form),
          dateWeekday: disbursementDateWeekday(form.date),
          approvalDateStart: order.approval_date || "2000-01-01",
          submitDisabled: !form.checked,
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
      totalText: order ? disbursementTotalText(form, order.loan_method) : "0 万",
      diffText: order ? mismatchText(order, form) : "",
      dateWeekday: disbursementDateWeekday(form.date),
      submitDisabled: this.data.submitting || !form.checked,
    });
  },

  updateField(field: keyof DisbursementForm, value: string | boolean) {
    const form = { ...this.data.form, [field]: value } as DisbursementForm;
    const errors = { ...this.data.errors };
    if (field === "date") {
      delete errors.disbursement_date;
    } else if (field === "commercialWan") {
      delete errors.disbursement_commercial_amount;
    } else if (field === "fundWan") {
      delete errors.disbursement_fund_amount;
    } else if (field === "note") {
      delete errors.disbursement_note;
    } else if (field === "checked") {
      delete errors.amount_consistent;
    }
    this.setData({ form, errors }, () => this.refreshDerived());
  },

  onTextInput(event: WechatMiniprogram.Input) {
    const field = event.currentTarget.dataset.field as keyof DisbursementForm | undefined;
    if (!field) {
      return;
    }
    this.updateField(field, event.detail.value);
  },

  onDateChange(event: WechatMiniprogram.PickerChange) {
    this.updateField("date", String(event.detail.value));
  },

  onCheckChange(event: WechatMiniprogram.CustomEvent<{ value: string[] }>) {
    const checked = (event.detail.value || []).length > 0;
    this.updateField("checked", checked);
  },

  focusFirstError(errors: Record<string, string>) {
    const first = Object.keys(DISBURSEMENT_FIELD_IDS).find((key) => errors[key]);
    if (!first) {
      return;
    }
    const id = DISBURSEMENT_FIELD_IDS[first];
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
    if (this.data.submitting || !this.data.form.checked) {
      return;
    }
    const order = this.data.order;
    if (!order) {
      return;
    }
    const errors = validateDisbursementForm(this.data.form, order);
    this.setData({ errors, submitError: "" });
    if (Object.keys(errors).length > 0) {
      this.focusFirstError(errors);
      return;
    }
    this.setData({ submitting: true, submitDisabled: true });
    try {
      const payload = buildDisbursementPayload(this.data.form, order);
      const response = await request<Order>(`/orders/${order.id}/disbursement`, {
        method: "POST",
        data: payload,
        idempotencyKey: this.data.idempotencyKey,
      });
      this.setData({ submitting: false });
      wx.showToast({ title: "放款登记好了", icon: "success", duration: 2000 });
      // 038：放款登记完成后进过户资料维护页，不再回当前详情。
      leaveTimer = setTimeout(
        () => goAfterStageAction("disbursement", response, "ops"),
        800,
      ) as unknown as number;
    } catch (error) {
      const mapped: Record<string, string> = {};
      let unmapped = false;
      const fundOnly = (order.loan_method ?? "商贷") === "公积金";
      const aliases: Record<string, string> = {
        disbursement_amount: fundOnly
          ? "disbursement_fund_amount"
          : "disbursement_commercial_amount",
        commercial_loan_amount: "disbursement_commercial_amount",
        fund_loan_amount: "disbursement_fund_amount",
        loan_amount: fundOnly ? "disbursement_fund_amount" : "disbursement_commercial_amount",
      };
      if (isApiError(error)) {
        for (const entry of Object.entries(error.fieldErrors || {})) {
          const key = aliases[entry[0]] || entry[0];
          if (DISBURSEMENT_FIELD_IDS[key]) {
            mapped[key] = entry[1];
          } else {
            unmapped = true;
          }
        }
      }
      this.setData({
        submitting: false,
        submitDisabled: !this.data.form.checked,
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

  onTransferTap() {
    const order = this.data.order;
    if (!order) {
      return;
    }
    wx.navigateTo({
      url: `/pages/order/transfer/index?id=${order.id}&mode=ops`,
      fail() {
        wx.showToast({ title: "过户文件页打开失败", icon: "none" });
      },
    });
  },

});
