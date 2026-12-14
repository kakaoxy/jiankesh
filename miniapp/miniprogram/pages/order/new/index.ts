/**
 * 新建报单（032 §5.3 / NewOrder.dc.html + Piece-5）。
 * 页面索引只保留生命周期与事件编排；表单构造/校验/映射见 helpers.ts，
 * 字段、选择器、资料与提交动作见各自 *-actions.ts。
 */
import { ensureSession, hasPermission, type LoginUser } from "../../../utils/auth";
import { todayISO } from "../../../utils/format";
import {
  loadBanks,
  loadSalesOptions,
  loadStores,
  type OptionItem,
} from "../../../utils/options";
import { createIdempotencyKey, errorMessage } from "../../../utils/request";
import {
  attachmentStats,
  dateMeta,
  defaultForm,
  emptyAttachments,
  loanTotal,
  LOAN_METHODS,
  MARRIAGE_OPTIONS,
  LOAN_COUNT_OPTIONS,
  SUPERVISION_AGENCY_OPTIONS,
  SUPERVISION_OPTIONS,
  WORK_OPTIONS,
  type AttachmentSlotDraft,
  type FormErrors,
  type LoanCount,
  type LoanMethod,
  type Marriage,
  type NewOrderForm,
  type Supervision,
  type SupervisionAgency,
  type WorkType,
} from "./helpers";
import {
  changeAgency,
  changeDate,
  changeLoanCount,
  changeLoanMethod,
  changeMarriage,
  changeMerchantAdjust,
  changeMerchantSpecial,
  changeMerchantStage,
  changeMultiChild,
  changeSupervision,
  changeTime,
  changeWork,
  updateField,
  type FieldPage,
} from "./field-actions";
import {
  closeAgentPicker,
  closeBankPicker,
  closeCreateAgent,
  closeCreateStore,
  closeSalesPicker,
  closeStorePicker,
  confirmCreateAgent,
  confirmCreateStore,
  openAgentPicker,
  openBankPicker,
  openCreateAgent,
  openCreateStore,
  openSalesPicker,
  openStorePicker,
  selectAgent,
  selectBank,
  selectSales,
  selectStore,
  updateCreateAgentName,
  updateCreateAgentPhone,
  updateCreateStoreAddress,
  updateCreateStoreName,
  type OptionPage,
} from "./option-actions";
import {
  addAttachments,
  previewAttachment,
  removeAttachment,
  uploadAllAttachments,
  type AttachmentPage,
} from "./attachment-actions";
import { clearSubmitTimer, focusFirstError, submitOrder, type SubmitPage } from "./submit-actions";

interface PageQuery {
  from?: string;
}

Page({
  data: {
    loading: true,
    error: "",
    permissionDenied: false,
    optionError: "",
    storesLoading: false,
    user: null as LoginUser | null,
    form: {} as NewOrderForm,
    errors: {} as FormErrors,
    today: "",
    dateDisplay: "",
    dateWeekday: "",
    totalDisplay: "—",
    totalSub: "",
    loanMethods: LOAN_METHODS,
    marriageOptions: MARRIAGE_OPTIONS,
    workOptions: WORK_OPTIONS,
    loanCountOptions: LOAN_COUNT_OPTIONS,
    supervisionOptions: SUPERVISION_OPTIONS,
    agencyOptions: SUPERVISION_AGENCY_OPTIONS,
    openGroups: { merchant: false, house: false, customer: false },
    storeOptions: [] as OptionItem[],
    agentOptions: [] as OptionItem[],
    salesOptions: [] as OptionItem[],
    bankOptions: [] as OptionItem[],
    storePickerShow: false,
    agentPickerShow: false,
    salesPickerShow: false,
    bankPickerShow: false,
    createStoreShow: false,
    createStoreName: "",
    createStoreAddress: "",
    createStoreError: "",
    creatingStore: false,
    createAgentShow: false,
    createAgentName: "",
    createAgentPhone: "",
    createAgentError: "",
    creatingAgent: false,
    attachments: emptyAttachments() as AttachmentSlotDraft[],
    attachmentStats: { categories: 0, files: 0 },
    canAttach: true,
    salesHint: "",
    submitting: false,
    submitError: "",
    submitKey: "",
  },

  onLoad(_query: PageQuery) {
    this.setData({ today: "", submitKey: createIdempotencyKey() });
    this.initialize();
  },

  /** 提交成功后是延时跳转：离开本页时取消，避免从别的页面被拽进新单详情。 */
  onUnload() {
    clearSubmitTimer(this.context<SubmitPage>());
  },

  async initialize() {
    this.setData({ loading: true, error: "", permissionDenied: false });
    try {
      const user = await ensureSession();
      if (!hasPermission(user, "order.appointment.create")) {
        this.setData({ loading: false, permissionDenied: true });
        return;
      }
      this.setData({
        user,
        form: defaultForm(user),
        today: todayISO(),
        canAttach: true,
        submitKey: createIdempotencyKey(),
      });
      await this.loadOptions(user);
      this.refreshDerived();
      this.setData({ loading: false });
    } catch (error) {
      this.setData({ loading: false, error: errorMessage(error) });
    }
  },

  onRetry() {
    this.initialize();
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: "/pages/index/index" });
  },

  async loadOptions(user: LoginUser) {
    const [stores, banks, sales] = await Promise.allSettled([
      loadStores(),
      loadBanks(),
      loadSalesOptions(),
    ]);
    const failed: string[] = [];
    const patch: Record<string, unknown> = {};
    if (stores.status === "fulfilled") {
      patch.storeOptions = stores.value;
    } else {
      failed.push("门店");
    }
    if (banks.status === "fulfilled") {
      patch.bankOptions = banks.value;
    } else {
      failed.push("银行");
    }
    if (sales.status === "fulfilled") {
      patch.salesOptions = sales.value.some((item) => item.id === user.id)
        ? sales.value
        : [{ id: user.id, name: user.name }, ...sales.value];
    } else {
      failed.push("业务员");
    }
    patch.optionError = failed.length > 0 ? `${failed.join("、")}选项加载失败` : "";
    this.setData(patch);
  },

  async onReloadOptions() {
    if (!this.data.user) {
      return;
    }
    await this.loadOptions(this.data.user);
    wx.showToast({ title: "已刷新选项", icon: "none" });
  },

  refreshDerived() {
    const form = this.data.form;
    const date = dateMeta(form.appointment_date);
    const total = loanTotal(form);
    const user = this.data.user;
    const isSelf = !user || form.sales_id === user.id;
    this.setData({
      dateDisplay: date.text,
      dateWeekday: date.weekday,
      totalDisplay: total.display,
      totalSub: total.sub,
      attachmentStats: attachmentStats(this.data.attachments),
      canAttach: isSelf,
      salesHint: isSelf ? "" : "订单归属改为所选销售人",
    });
  },

  patchForm(patch: Partial<NewOrderForm>) {
    this.setData({ form: { ...this.data.form, ...patch } }, () => this.refreshDerived());
  },

  context<T>(): T {
    return this as unknown as T;
  },

  // ---------- 字段 ----------
  onFieldInput(event: WechatMiniprogram.Input) {
    updateField(this.context<FieldPage>(), event.currentTarget.dataset.field as keyof NewOrderForm, event.detail.value);
  },

  onDateChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    changeDate(this.context<FieldPage>(), event.detail.value);
  },

  onTimeChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    changeTime(this.context<FieldPage>(), event.detail.value);
  },

  onLoanMethodTap(event: WechatMiniprogram.TouchEvent) {
    changeLoanMethod(this.context<FieldPage>(), event.currentTarget.dataset.value as LoanMethod);
  },

  onLoanCountTap(event: WechatMiniprogram.TouchEvent) {
    changeLoanCount(this.context<FieldPage>(), event.currentTarget.dataset.value as LoanCount);
  },

  onMultiChildTap(event: WechatMiniprogram.TouchEvent) {
    changeMultiChild(this.context<FieldPage>(), event.currentTarget.dataset.value as string);
  },

  onMarriageTap(event: WechatMiniprogram.TouchEvent) {
    changeMarriage(this.context<FieldPage>(), event.currentTarget.dataset.value as Marriage);
  },

  onWorkTap(event: WechatMiniprogram.TouchEvent) {
    changeWork(this.context<FieldPage>(), event.currentTarget.dataset.value as WorkType);
  },

  onSupervisionTap(event: WechatMiniprogram.TouchEvent) {
    changeSupervision(this.context<FieldPage>(), event.currentTarget.dataset.value as Supervision);
  },

  onAgencyTap(event: WechatMiniprogram.TouchEvent) {
    changeAgency(this.context<FieldPage>(), event.currentTarget.dataset.value as SupervisionAgency);
  },

  onMerchantStageTap(event: WechatMiniprogram.TouchEvent) {
    changeMerchantStage(this.context<FieldPage>(), event.currentTarget.dataset.value as string);
  },

  onMerchantSpecialTap(event: WechatMiniprogram.TouchEvent) {
    changeMerchantSpecial(this.context<FieldPage>(), event.currentTarget.dataset.value as string);
  },

  onMerchantAdjustTap(event: WechatMiniprogram.TouchEvent) {
    changeMerchantAdjust(
      this.context<FieldPage>(),
      event.currentTarget.dataset.value as "increase" | "decrease",
    );
  },

  onToggleGroup(event: WechatMiniprogram.TouchEvent) {
    const group = event.currentTarget.dataset.group as "merchant" | "house" | "customer";
    if (group) {
      this.setData({ [`openGroups.${group}`]: !this.data.openGroups[group] });
    }
  },

  // ---------- 选择器 ----------
  onOpenStorePicker() {
    openStorePicker(this.context<OptionPage>());
  },

  onCloseStorePicker() {
    closeStorePicker(this.context<OptionPage>());
  },

  onStoreSelect(event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>) {
    selectStore(this.context<OptionPage>(), event.detail.id, event.detail.name);
  },

  onOpenAgentPicker() {
    openAgentPicker(this.context<OptionPage>());
  },

  onCloseAgentPicker() {
    closeAgentPicker(this.context<OptionPage>());
  },

  onAgentSelect(event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>) {
    selectAgent(this.context<OptionPage>(), event.detail.id, event.detail.name);
  },

  onOpenSalesPicker() {
    openSalesPicker(this.context<OptionPage>());
  },

  onCloseSalesPicker() {
    closeSalesPicker(this.context<OptionPage>());
  },

  onSalesSelect(event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>) {
    selectSales(this.context<OptionPage>(), event.detail.id, event.detail.name);
  },

  onOpenBankPicker() {
    openBankPicker(this.context<OptionPage>());
  },

  onCloseBankPicker() {
    closeBankPicker(this.context<OptionPage>());
  },

  onBankSelect(event: WechatMiniprogram.CustomEvent<{ id: number; name: string }>) {
    selectBank(this.context<OptionPage>(), event.detail.id, event.detail.name);
  },

  onOpenCreateStore() {
    openCreateStore(this.context<OptionPage>());
  },

  onCloseCreateStore() {
    closeCreateStore(this.context<OptionPage>());
  },

  onCreateStoreNameInput(event: WechatMiniprogram.Input) {
    updateCreateStoreName(this.context<OptionPage>(), event.detail.value);
  },

  onCreateStoreAddressInput(event: WechatMiniprogram.Input) {
    updateCreateStoreAddress(this.context<OptionPage>(), event.detail.value);
  },

  async onCreateStoreConfirm() {
    if (this.data.creatingStore) {
      return;
    }
    await confirmCreateStore(this.context<OptionPage>());
  },

  onOpenCreateAgent() {
    openCreateAgent(this.context<OptionPage>());
  },

  onCloseCreateAgent() {
    closeCreateAgent(this.context<OptionPage>());
  },

  onCreateAgentNameInput(event: WechatMiniprogram.Input) {
    updateCreateAgentName(this.context<OptionPage>(), event.detail.value);
  },

  onCreateAgentPhoneInput(event: WechatMiniprogram.Input) {
    updateCreateAgentPhone(this.context<OptionPage>(), event.detail.value);
  },

  async onCreateAgentConfirm() {
    if (this.data.creatingAgent) {
      return;
    }
    await confirmCreateAgent(this.context<OptionPage>());
  },

  // ---------- 资料 ----------
  async onAttachmentAdd(event: WechatMiniprogram.TouchEvent) {
    const { category } = event.currentTarget.dataset as { category?: string };
    if (!category) {
      return;
    }
    await addAttachments(this.context<AttachmentPage>(), category);
  },

  onAttachmentPreview(event: WechatMiniprogram.TouchEvent) {
    const { category, tempid } = event.currentTarget.dataset as {
      category?: string;
      tempid?: string;
    };
    if (!category || !tempid) {
      return;
    }
    previewAttachment(this.context<AttachmentPage>(), category, tempid);
  },

  onAttachmentRemove(event: WechatMiniprogram.TouchEvent) {
    const { category, tempid } = event.currentTarget.dataset as {
      category?: string;
      tempid?: string;
    };
    if (!category || !tempid) {
      return;
    }
    removeAttachment(this.context<AttachmentPage>(), category, tempid);
  },

  async uploadAllAttachments(orderId: number): Promise<number> {
    return uploadAllAttachments(this.context<AttachmentPage>(), orderId);
  },

  // ---------- 提交 ----------
  onFocusFirstError(errors: FormErrors) {
    focusFirstError(this.context(), errors);
  },

  async onSubmit() {
    if (this.data.submitting) {
      return;
    }
    await submitOrder(this.context<SubmitPage>());
  },
});
