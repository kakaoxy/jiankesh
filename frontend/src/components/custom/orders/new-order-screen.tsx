"use client";

import { useRef, useState } from "react";
import { Info } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import { bankName, formatWan } from "@/lib/orders/presentation";
import { isValidIdCard, isValidPhone } from "@/lib/orders/order-no";
import { createOrder, fetchOrder, mapApiOrder, toYuan, uploadAttachmentRequest, type ApiOrderCreate } from "@/lib/orders/api";
import { optionalYuan } from "@/lib/orders/money";
import { useSubmission } from "@/lib/orders/use-submission";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import type { AgentOption, StoreOption } from "@/lib/orders/store-options";
import { useQuickCreateOptions } from "@/components/custom/orders/use-new-order-quick-create";
import {
  NewOrderAside,
  NewOrderHeader,
  NewOrderStages,
  NewOrderSuccess,
} from "@/components/custom/orders/new-order-parts";
import { QuickCreateAgentButton, QuickCreateStoreButton } from "@/components/custom/orders/new-order-quick-create";
import {
  AddressField,
  AgentField,
  SalesField,
  StoreField,
} from "@/components/custom/orders/order-form-fields";
import {
  ContractAmountField,
  LoanAmountFields,
  LoanCountField,
  LoanMethodField,
  MultiChildField,
} from "@/components/custom/orders/order-mortgage-fields";
import {
  CustomerFields,
  SpecialNoteField,
  NEW_CUSTOMER_IDS,
  type CustomerInfoValue,
} from "@/components/custom/orders/order-customer-fields";
import { OrderSection } from "@/components/custom/orders/order-ui";
import { BranchCombobox, type BranchOption } from "@/components/custom/orders/branch-combobox";
import { SupervisionField } from "@/components/custom/orders/supervision-field";
import {
  OrderAttachmentSlots,
  type AttachmentSlot,
  type PendingAttachment,
} from "@/components/custom/orders/order-attachment-slots";
import type { LoanCount, LoanMethod, Marriage, Order, Supervision, WorkType } from "@/lib/orders/types";
import type { MerchantOwnerOption } from "@/lib/api/merchant";

type SalesOption = {
  id: number;
  name: string;
};

type BankOption = {
  id: number;
  short_name: string;
};

type FormState = {
  signDate: string;
  signTime: string;
  address: string;
  storeId: number | null;
  agentId: number | null;
  salesId: number | null;
  contractAmount: string;
  amount: string;
  commercialAmount: string;
  fundAmount: string;
  loanMethod: LoanMethod | "";
  loanCount: LoanCount | "";
  multiChild: boolean;
  intentBankId: string;
  clientName: string;
  clientIdCard: string;
  clientPhone: string;
  marriage: Marriage | "";
  work: WorkType | "";
  supervision: Supervision;
  agency: string;
  remark: string;
};

const INITIAL_FORM: FormState = {
  signDate: "",
  signTime: "",
  address: "",
  storeId: null,
  agentId: null,
  salesId: null,
  contractAmount: "",
  amount: "",
  commercialAmount: "",
  fundAmount: "",
  loanMethod: "商贷",
  loanCount: "",
  multiChild: false,
  intentBankId: "",
  clientName: "",
  clientIdCard: "",
  clientPhone: "",
  marriage: "",
  work: "",
  supervision: "暂不确定",
  agency: "",
  remark: "",
};

const REPORT_SLOTS = ATTACHMENT_CATEGORIES.dispatch.map((category) => ({
  stage: "dispatch" as const,
  category,
}));

type FieldErrors = Partial<Record<keyof FormState, string>>;

/** 表单错误键 → 控件 id；本地校验按错误对象键顺序取首错，服务端 422 按此顺序取首错。 */
const FIELD_FOCUS: Record<keyof FormState, string> = {
  signDate: "new-sign-date",
  signTime: "new-sign-time",
  address: "new-address",
  storeId: "new-store",
  agentId: "new-agent",
  salesId: "new-sales",
  contractAmount: "new-contract",
  amount: "new-amount",
  commercialAmount: "new-commercial",
  fundAmount: "new-fund",
  loanMethod: "new-loan-method",
  loanCount: "new-loan-count",
  multiChild: "new-multi-child",
  intentBankId: "new-intent",
  clientName: "new-client",
  clientIdCard: "new-idcard",
  clientPhone: "new-phone",
  marriage: "new-marriage",
  work: "new-work",
  supervision: "new-supervision",
  agency: "new-agency",
  remark: "new-remark",
};

export function NewOrderScreen({
  salesId,
  salesName,
  salesPeople,
  salesOptionsFailed = false,
  stores,
  agents,
  banks,
  bankOptionsFailed = false,
  lookupFailed = false,
  canCreateStore = false,
  canCreateAgent = false,
  storeOwners = [],
  lockStoreOwner = false,
}: {
  salesId: number;
  salesName: string;
  salesPeople: SalesOption[];
  salesOptionsFailed?: boolean;
  stores: StoreOption[];
  agents: AgentOption[];
  banks: BankOption[];
  bankOptionsFailed?: boolean;
  lookupFailed?: boolean;
  canCreateStore?: boolean;
  canCreateAgent?: boolean;
  storeOwners?: MerchantOwnerOption[];
  lockStoreOwner?: boolean;
}) {
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();
  const [form, setForm] = useState<FormState>({ ...INITIAL_FORM, salesId });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState<Order | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  // 预约单已创建但附件仍在上传时，防止重复点击再建一单。
  const createdRef = useRef(false);
  const canAttach = form.salesId === salesId;

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  const { storeOptions, agentOptions, handleStoreCreated, handleAgentCreated } = useQuickCreateOptions({
    stores,
    agents,
    onSelectStore: (storeId, nextStore) => selectStore(storeId, nextStore),
    onSelectAgent: (agentId) => update("agentId", agentId),
  });

  const storeAgents = form.storeId === null ? [] : agentOptions.filter((item) => item.store_id === form.storeId);
  // 门店归属跟随销售人：只展示“所选销售人本人维护”的门店，切换销售人时清空旧门店/经纪人。
  const visibleStores =
    form.salesId === null ? [] : storeOptions.filter((item) => item.owner_id === form.salesId);
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  const store = storeOptions.find((item) => item.id === form.storeId);
  const selectedAgent = agentOptions.find((item) => item.id === form.agentId) ?? null;
  const selectedSales = salesPeople.find((item) => item.id === form.salesId);
  const selectedBank = banks.find((item) => String(item.id) === form.intentBankId);
  // 意向银行仍是银行级字段；复用组合框只为输入筛选，选项展示银行名称。
  const bankComboboxOptions: BranchOption[] = banks.map((item) => ({
    id: String(item.id),
    shortName: item.short_name,
    branch: "",
    // 全称仅用于输入匹配（如“中信银行”），展示与主名称重复时组合框会隐藏。
    fullName: bankName(item.short_name),
    region: "",
  }));
  const isCombo = form.loanMethod === "组合贷";
  const isCommercial = form.loanMethod === "商贷";
  const isFund = form.loanMethod === "公积金";
  const amountLabel = isCommercial
    ? "商贷金额（万元）"
    : isFund
      ? "公积金金额（万元）"
      : "贷款金额（万元）";
  const mortgageTotal = isCombo
    ? Number(form.commercialAmount || 0) + Number(form.fundAmount || 0)
    : Number(form.amount || 0);
  const asideCommercial = isCombo
    ? Number(form.commercialAmount || 0)
    : isCommercial
      ? Number(form.amount || 0)
      : undefined;
  const asideFund = isCombo
    ? Number(form.fundAmount || 0)
    : isFund
      ? Number(form.amount || 0)
      : undefined;

  function selectStore(storeId: number | null, storeOverride?: StoreOption) {
    const nextStore = storeOverride ?? storeOptions.find((item) => item.id === storeId) ?? null;
    const firstAgent = agentOptions.find((item) => item.store_id === storeId) ?? null;
    setForm((current) => ({
      ...current,
      storeId,
      agentId: firstAgent?.id ?? null,
      address: current.address.trim() === "" ? (nextStore?.address ?? "") : current.address,
    }));
    setErrors((current) => ({ ...current, storeId: undefined, agentId: undefined }));
  }

  function selectSales(nextSalesId: number | null) {
    if (form.salesId === nextSalesId) return;
    setForm((current) => ({
      ...current,
      salesId: nextSalesId,
      // 门店归属随销售人变化，旧门店/经纪人与新销售人可能不一致，直接清空重选。
      storeId: null,
      agentId: null,
      address: "",
    }));
    setErrors((current) => ({
      ...current,
      salesId: undefined,
      storeId: undefined,
      agentId: undefined,
    }));
  }

  function changeCustomer(patch: Partial<CustomerInfoValue>) {
    setForm((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) next[key as keyof FormState] = undefined;
      return next;
    });
  }

  function pickPending(slot: AttachmentSlot, file: File) {
    setPendingAttachments((current) => [
      ...current,
      {
        id: `${Date.now()}-${current.length}-${file.name}`,
        stage: slot.stage,
        category: slot.category,
        file,
      },
    ]);
  }

  function removePending(id: string) {
    setPendingAttachments((current) => current.filter((item) => item.id !== id));
  }

  function focusField(key: keyof FormState) {
    window.setTimeout(() => {
      const target = document.getElementById(FIELD_FOCUS[key]);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.focus({ preventScroll: true });
      // 分段控件（贷款方式/贷款套数等）容器本身不可聚焦，退化为聚焦首个选项按钮。
      if (document.activeElement !== target) {
        target.querySelector<HTMLElement>("button, input, select, textarea")?.focus({ preventScroll: true });
      }
    }, 60);
  }

  /** 本地校验按错误对象插入顺序定位；服务端 422 按表单顺序定位。 */
  function focusFirstError(next: FieldErrors, formOrder = false) {
    const keys = formOrder
      ? (Object.keys(FIELD_FOCUS) as (keyof FormState)[])
      : (Object.keys(next) as (keyof FormState)[]);
    const first = keys.find((key) => next[key]);
    if (first) focusField(first);
  }

  async function submit() {
    if (createdRef.current) return;
    const next: FieldErrors = {};
    const contractAmount = Number(form.contractAmount);
    const commercialAmount = Number(form.commercialAmount || 0);
    const fundAmount = Number(form.fundAmount || 0);
    const loanAmount = isCombo ? commercialAmount + fundAmount : Number(form.amount);
    const storeId = form.storeId;
    if (!form.salesId) next.salesId = "请选择销售人";
    if (!storeId) next.storeId = "请选择签单门店";
    if (!form.loanMethod) next.loanMethod = "请选择贷款方式";
    if (!form.signDate) next.signDate = "请填写签单日期";
    if (!form.signTime) next.signTime = "请填写签单时间";
    if (form.contractAmount.trim() && (!Number.isFinite(contractAmount) || contractAmount <= 0)) {
      next.contractAmount = "合同价必须大于 0";
    }
    if (isCombo) {
      if (!Number.isFinite(commercialAmount) || commercialAmount <= 0) {
        next.commercialAmount = "组合贷商贷金额必须大于 0";
      }
      if (!Number.isFinite(fundAmount) || fundAmount <= 0) {
        next.fundAmount = "组合贷公积金金额必须大于 0";
      }
    } else if (isCommercial && (!Number.isFinite(loanAmount) || loanAmount <= 0)) {
      next.amount = "商贷金额必须大于 0";
    } else if (form.amount.trim() && (!Number.isFinite(loanAmount) || loanAmount <= 0)) {
      next.amount = "贷款金额必须大于 0";
    }
    const name = form.clientName.trim();
    if (name && name.length < 2) next.clientName = "姓名至少 2 个字";
    else if (name.length > 50) next.clientName = "姓名不能超过 50 个字";
    const idCard = form.clientIdCard.trim();
    if (idCard && !isValidIdCard(idCard)) next.clientIdCard = "请填写 15/18 位身份证号（末位可为 X）";
    const phone = form.clientPhone.trim();
    if (phone && !isValidPhone(phone)) next.clientPhone = "请填写正确的手机号或固话";
    if (form.contractAmount.trim() && loanAmount > contractAmount) {
      if (isCombo) next.commercialAmount = "商贷与公积金合计不能超过合同价";
      else if (isCommercial) next.amount = "商贷金额不能超过合同价";
      else next.amount = "贷款金额不能超过合同价";
    }
    if (needsAgency && !form.agency) next.agency = "请选择监管机构";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstError(next);
      toast({ title: "还有必填项未完成", description: "请按表单提示补充后再提交。", variant: "error" });
      return;
    }
    if (pendingAttachments.length > 0 && !canAttach) {
      toast({ title: "无法上传报单资料", description: "资料只能由当前登录的报单人上传，请清空资料或改回报单人。", variant: "error" });
      return;
    }
    // 上面的必填校验已拦住空门店；这里收窄类型，避免 spec 生成后 store_id 必填类型报错。
    if (storeId === null) return;

    const agent = agentOptions.find((item) => item.id === form.agentId);
    const payload: ApiOrderCreate = {
      appointment_date: form.signDate,
      appointment_time: form.signTime,
      appointment_address: form.address.trim() || null,
      sales_id: form.salesId,
      customer_name: form.clientName.trim() || null,
      customer_phone: form.clientPhone.trim() || null,
      customer_id_card: form.clientIdCard.trim().toUpperCase() || null,
      marriage: form.marriage || null,
      work_type: form.work || null,
      special_note: form.remark.trim() || null,
      store_id: storeId,
      store_name: store?.name ?? null,
      agent_id: form.agentId,
      agent_name: agent?.name ?? null,
      contract_amount: form.contractAmount.trim() ? toYuan(contractAmount) : null,
      loan_method: (form.loanMethod || null) as LoanMethod | null,
      // 030：金额选填时留空必须提交 null；提交 0.00 会被后端当成「金额为 0」而误拒（纯公积金）。
      loan_amount: isCombo ? toYuan(loanAmount) : optionalYuan(form.amount, true),
      commercial_loan_amount: isCombo
        ? toYuan(commercialAmount)
        : isCommercial
          ? optionalYuan(form.amount, true)
          : null,
      fund_loan_amount: isCombo
        ? toYuan(fundAmount)
        : isFund
          ? optionalYuan(form.amount, true)
          : null,
      loan_count: (form.loanCount || null) as LoanCount | null,
      multi_child: form.multiChild,
      intention_bank_id: form.intentBankId ? Number(form.intentBankId) : null,
      merchant_policy: null,
      supervision: form.supervision,
      supervision_agency: needsAgency ? (form.agency as "置业担保" | "同策") : null,
      supervision_agency_name: null,
    };
    const result = await run(async () => {
      const created = mapApiOrder(await createOrder(payload));
      createdRef.current = true;
      return created;
    });
    if (result.ok) {
      const created = result.value;
      let failed = 0;
      if (pendingAttachments.length > 0) {
        if (created.id === undefined) {
          failed = pendingAttachments.length;
        } else {
          const orderId = created.id;
          const outcomes = await Promise.all(
            pendingAttachments.map(async (item) => {
              try {
                await uploadAttachmentRequest(orderId, item.file, item.stage, item.category);
                return true;
              } catch {
                return false;
              }
            }),
          );
          failed = outcomes.filter((ok) => !ok).length;
        }
      }
      let nextOrder = created;
      if (pendingAttachments.length > 0 && failed < pendingAttachments.length) {
        try {
          nextOrder = mapApiOrder(await fetchOrder(created.key));
        } catch {
          nextOrder = created;
        }
      }
      setPendingAttachments([]);
      setSubmitted(nextOrder);
      toast({
        title: "报单已提交",
        description:
          failed > 0
            ? `预约单 ${nextOrder.appointmentNo ?? nextOrder.key} 已生成，${failed} 份资料上传失败，请联系跟单人补传。`
            : `预约单 ${nextOrder.appointmentNo ?? nextOrder.key} 已生成，等待派单。`,
      });
      return;
    }
    if (result.reason === "busy") return;
    const mapped: FieldErrors = {};
    for (const [field, message] of Object.entries(result.fieldErrors ?? {})) {
      if (field === "customer_name") mapped.clientName = message;
      else if (field === "customer_phone") mapped.clientPhone = message;
      else if (field === "customer_id_card") mapped.clientIdCard = message;
      else if (field === "contract_amount") mapped.contractAmount = message;
      else if (field === "commercial_loan_amount") {
        mapped[isCombo ? "commercialAmount" : "amount"] = message;
      } else if (field === "fund_loan_amount") {
        mapped[isCombo ? "fundAmount" : "amount"] = message;
      } else if (field === "loan_amount") {
        mapped.amount = message;
      } else if (field === "appointment_date") mapped.signDate = message;
      else if (field === "appointment_time") mapped.signTime = message;
      else if (field === "appointment_address") mapped.address = message;
      else if (field === "store_id") mapped.storeId = message;
      else if (field === "agent_id") mapped.agentId = message;
      else if (field === "sales_id") mapped.salesId = message;
      else if (field === "marriage") mapped.marriage = message;
      else if (field === "work_type") mapped.work = message;
      else if (field === "loan_method") mapped.loanMethod = message;
      else if (field === "loan_count") mapped.loanCount = message;
      else if (field === "supervision") mapped.supervision = message;
      else if (field === "supervision_agency") mapped.agency = message;
      else if (field === "supervision_agency_name") mapped.agency = message;
      else if (field === "special_note") mapped.remark = message;
    }
    setErrors(mapped);
    if (Object.keys(mapped).length > 0) focusFirstError(mapped, true);
  }

  function reset() {
    createdRef.current = false;
    setForm({ ...INITIAL_FORM, salesId });
    setErrors({});
    setPendingAttachments([]);
    setSubmitted(null);
  }

  if (submitted) {
    return <NewOrderSuccess submitted={submitted} intentBank={selectedBank?.short_name ?? ""} onReset={reset} />;
  }
  return (
    <div className="flex flex-col gap-4">
      <NewOrderHeader salesName={selectedSales?.name ?? salesName} storeName={store?.name ?? ""} />

      <NewOrderStages />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-3.5">
          {submitError ? (
            <p className="rounded-[8px] border border-primary-border bg-danger-row px-3 py-2 text-[12px] leading-[1.55] text-primary-text">
              {submitError}
            </p>
          ) : null}
          <OrderSection index={1} title="签单基础" hint="预约信息与销售归属">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="预计签单日期" htmlFor="new-sign-date" required error={errors.signDate}>
                <Input id="new-sign-date" type="date" value={form.signDate} onChange={(event) => update("signDate", event.target.value)} aria-invalid={Boolean(errors.signDate)} />
              </Field>
              <Field label="预计签单时间" htmlFor="new-sign-time" required error={errors.signTime}>
                <Input id="new-sign-time" type="time" value={form.signTime} onChange={(event) => update("signTime", event.target.value)} aria-invalid={Boolean(errors.signTime)} />
              </Field>
            </div>
            {lookupFailed ? (
              <p className="rounded-[8px] border border-status-danger/30 bg-status-danger/5 px-3 py-2 text-[12px] text-status-danger">
                商户门店/经纪人数据加载失败，暂不能提交报单，请刷新后重试。
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <StoreField
                id="new-store"
                stores={visibleStores}
                value={form.storeId}
                onChange={selectStore}
                error={errors.storeId}
                required
                emptyText={form.salesId === null ? "请先选择销售人" : "该销售人暂无启用门店"}
                action={
                  canCreateStore && canAttach ? (
                    <QuickCreateStoreButton
                      currentUserId={salesId}
                      currentUserName={salesName}
                      owners={storeOwners}
                      lockOwner={lockStoreOwner}
                      disabled={lookupFailed}
                      onCreated={handleStoreCreated}
                    />
                  ) : null
                }
              />
              <SalesField
                id="new-sales"
                options={salesPeople}
                value={form.salesId}
                onChange={selectSales}
                error={errors.salesId}
                description={salesOptionsFailed ? "员工列表加载失败，仅可选择本人" : "默认本人，可选择其他有报单权限的员工"}
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <AgentField
                id="new-agent"
                agents={storeAgents}
                value={form.agentId}
                onChange={(agentId) => update("agentId", agentId)}
                placeholder={
                  form.storeId === null
                    ? form.salesId === null
                      ? "请先选择销售人"
                      : "请先选择签单门店"
                    : "请选择经纪人"
                }
                description="按门店联动"
                error={errors.agentId}
                action={
                  canCreateAgent ? (
                    <QuickCreateAgentButton store={store ?? null} disabled={lookupFailed} onCreated={handleAgentCreated} />
                  ) : null
                }
              />
              <Field label="对接人电话" htmlFor="new-agent-phone" description="随经纪人档案自动更新">
                <Input id="new-agent-phone" value={selectedAgent?.phone ?? ""} placeholder={form.agentId ? "经纪人未维护电话" : "选择经纪人后带出"} readOnly aria-readonly />
              </Field>
            </div>
            <AddressField
              id="new-address"
              value={form.address}
              onChange={(value) => update("address", value)}
              error={errors.address}
              placeholder="填写预约签单的详细地址"
              description="选择签单门店后，地址为空时自动带出门店地址"
            />
          </OrderSection>

          <OrderSection index={2} title="按揭需求" hint="金额为万元">
            <div className="grid gap-3 sm:grid-cols-2">
              <ContractAmountField
                idPrefix="new"
                value={form.contractAmount}
                onChange={(value) => update("contractAmount", value)}
                error={errors.contractAmount}
              />
              <LoanMethodField
                idPrefix="new"
                value={form.loanMethod}
                onChange={(value) => update("loanMethod", value)}
                error={errors.loanMethod}
                required
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <LoanCountField
                idPrefix="new"
                value={form.loanCount}
                onChange={(value) => update("loanCount", value)}
                error={errors.loanCount}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <LoanAmountFields
                idPrefix="new"
                isCombo={isCombo}
                amount={form.amount}
                commercialAmount={form.commercialAmount}
                fundAmount={form.fundAmount}
                onAmountChange={(value) => update("amount", value)}
                onCommercialChange={(value) => update("commercialAmount", value)}
                onFundChange={(value) => update("fundAmount", value)}
                amountLabel={amountLabel}
                amountRequired={isCommercial}
                commercialRequired={isCombo}
                fundRequired={isCombo}
                amountError={errors.amount}
                commercialError={errors.commercialAmount}
                fundError={errors.fundAmount}
              />
            </div>
            {isCombo ? (
              <p className="text-[12px] text-muted-foreground sm:col-span-2">
                合计 {formatWan(mortgageTotal)} 万，自动生成贷款总额
              </p>
            ) : null}
            <div className="flex items-center justify-between gap-2 rounded-[8px] bg-surface-raised px-3 py-2 text-[12px]">
              <span className="text-muted-foreground">首付测算</span>
              <span className="font-semibold text-foreground">
                {formatWan(Math.max(0, Number(form.contractAmount) - mortgageTotal))} 万 ·{" "}
                {Number(form.contractAmount) > 0 ? (((Number(form.contractAmount) - mortgageTotal) / Number(form.contractAmount)) * 100).toFixed(1) : "0.0"}%
              </span>
            </div>
            <p className="flex items-start gap-1.5 text-[12px] text-muted-foreground">
              <Info aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              首付 = 合同价 − 贷款金额，最终首付比例与可贷金额以银行审批为准。
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <MultiChildField idPrefix="new" value={form.multiChild} onChange={(value) => update("multiChild", value)} />
              <Field
                label="意向银行"
                htmlFor="new-intent"
                description={bankOptionsFailed ? "银行库加载失败，刷新页面重试；可先留空" : "选填 · 来自启用中的合作银行，最终以派单为准"}
              >
                <BranchCombobox
                  id="new-intent"
                  ariaLabel="意向银行"
                  branches={bankComboboxOptions}
                  value={form.intentBankId || null}
                  onChange={(next) => update("intentBankId", next ?? "")}
                  disabled={bankOptionsFailed}
                  noun="银行"
                  clearLabel="清空意向银行"
                  placeholder={
                    bankOptionsFailed ? "银行库加载失败" : banks.length ? "输入银行名称搜索" : "暂无可选银行"
                  }
                />
              </Field>
            </div>
            <SupervisionField
              idPrefix="new"
              supervision={form.supervision}
              agency={form.agency}
              allowOther={false}
              error={{ supervision: errors.supervision, agency: errors.agency }}
              onChange={(patch) => {
                setForm((current) => ({
                  ...current,
                  ...(patch.supervision !== undefined ? { supervision: patch.supervision } : {}),
                  ...(patch.agency !== undefined ? { agency: patch.agency } : {}),
                }));
                setErrors((current) => ({
                  ...current,
                  ...(patch.supervision !== undefined ? { supervision: undefined } : {}),
                  ...(patch.agency !== undefined ? { agency: undefined } : {}),
                }));
              }}
              hint="监管情况可在签单确认前补充；选择「纯监管」或「带押过户」后需指定监管机构。"
            />
          </OrderSection>

          <OrderSection index={3} title="客户信息" hint="选填 · 可在签单确认前补充">
            <CustomerFields
              ids={NEW_CUSTOMER_IDS}
              value={{
                clientName: form.clientName,
                clientIdCard: form.clientIdCard,
                clientPhone: form.clientPhone,
                marriage: form.marriage,
                work: form.work,
              }}
              errors={errors}
              onChange={changeCustomer}
            />
            <div className="border-t border-divider-users pt-3">
              <p className="mb-2 text-[12px] font-medium tracking-[0.06em] text-muted-foreground">报单资料</p>
              <OrderAttachmentSlots
                groups={[{ slots: REPORT_SLOTS }]}
                canUpload={canAttach}
                pending={pendingAttachments}
                onPickPending={pickPending}
                onRemovePending={removePending}
                hint="提交报单后自动上传；支持 JPG/PNG/WebP/PDF，单文件不超过 50MB。未上传资料请联系跟单人补传。"
              />
            </div>
          </OrderSection>

          <OrderSection index={4} title="备注" hint="选填">
            <SpecialNoteField
              id="new-remark"
              value={form.remark}
              onChange={(value) => update("remark", value)}
              maxLength={500}
              placeholder="例如：客户希望周末签约，或需要提前准备特定材料。"
            />
          </OrderSection>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-4 py-3">
            <p className="text-[12px] text-muted-foreground">提交后生成预约单，不生成正式订单编号；签单确认后才生成。</p>
            <ActionButton onClick={submit} disabled={submitting || lookupFailed}>
              {submitting ? "提交中…" : "提交报单"}
            </ActionButton>
          </div>
        </div>

        <NewOrderAside
          form={{
            clientName: form.clientName,
            contractAmount: form.contractAmount,
            amount: form.amount,
            loanMethod: form.loanMethod,
            loanCount: form.loanCount,
            intentBank: selectedBank?.short_name ?? "",
            supervision: form.supervision,
          }}
          storeName={store?.name ?? ""}
          salesName={selectedSales?.name ?? salesName}
          loanValue={mortgageTotal}
          commercialValue={asideCommercial}
          fundValue={asideFund}
        />
      </div>
    </div>
  );
}
