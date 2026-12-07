"use client";

import { useState } from "react";
import { Info } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import { LOAN_METHODS } from "@/lib/orders/options";
import { formatWan } from "@/lib/orders/presentation";
import { isValidIdCard, isValidPhone } from "@/lib/orders/order-no";
import { createOrder, fetchOrder, mapApiOrder, toYuan, uploadAttachmentRequest, type ApiOrderCreate } from "@/lib/orders/api";
import { useSubmission } from "@/lib/orders/use-submission";
import {
  type AgentOption,
  type StoreOption,
  useQuickCreateOptions,
} from "@/components/custom/orders/use-new-order-quick-create";
import {
  CustomerInfoSection,
  FormSection,
  NewOrderAside,
  NewOrderHeader,
  NewOrderStages,
  NewOrderSuccess,
  Segment,
  type CustomerInfoValues,
} from "@/components/custom/orders/new-order-parts";
import { QuickCreateAgentButton, QuickCreateStoreButton } from "@/components/custom/orders/new-order-quick-create";
import { StoreCombobox } from "@/components/custom/orders/new-order-store-combobox";
import { SupervisionField } from "@/components/custom/orders/supervision-field";
import type { AttachmentSlot, PendingAttachment } from "@/components/custom/orders/order-attachment-slots";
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
  loanMethod: "",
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

type FieldErrors = Partial<Record<keyof FormState, string>>;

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
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  const store = storeOptions.find((item) => item.id === form.storeId);
  const selectedAgent = agentOptions.find((item) => item.id === form.agentId) ?? null;
  const selectedSales = salesPeople.find((item) => item.id === form.salesId);
  const selectedBank = banks.find((item) => String(item.id) === form.intentBankId);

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

  function changeAgent(value: string) {
    const agentId = Number(value) || null;
    setForm((current) => ({ ...current, agentId }));
    setErrors((current) => ({ ...current, agentId: undefined }));
  }

  function changeCustomer(patch: Partial<CustomerInfoValues>) {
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

  async function submit() {
    const next: FieldErrors = {};
    const contractAmount = Number(form.contractAmount);
    const isCombo = form.loanMethod === "组合贷";
    const commercialAmount = Number(form.commercialAmount || 0);
    const fundAmount = Number(form.fundAmount || 0);
    const loanAmount = isCombo ? commercialAmount + fundAmount : Number(form.amount);
    if (!form.salesId) next.salesId = "请选择销售人";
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
      else next.amount = "贷款金额不能超过合同价";
    }
    if (needsAgency && !form.agency) next.agency = "请选择监管机构";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      toast({ title: "还有必填项未完成", description: "请按表单提示补充后再提交。", variant: "error" });
      return;
    }
    if (pendingAttachments.length > 0 && !canAttach) {
      toast({ title: "无法上传报单资料", description: "资料只能由当前登录的报单人上传，请清空资料或改回报单人。", variant: "error" });
      return;
    }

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
      store_id: form.storeId,
      store_name: store?.name ?? null,
      agent_id: form.agentId,
      agent_name: agent?.name ?? null,
      contract_amount: form.contractAmount.trim() ? toYuan(contractAmount) : null,
      loan_method: (form.loanMethod || null) as LoanMethod | null,
      loan_amount: isCombo || form.amount.trim() ? toYuan(loanAmount) : null,
      commercial_loan_amount: isCombo ? toYuan(commercialAmount) : null,
      fund_loan_amount: isCombo ? toYuan(fundAmount) : null,
      loan_count: (form.loanCount || null) as LoanCount | null,
      multi_child: form.multiChild,
      intention_bank_id: form.intentBankId ? Number(form.intentBankId) : null,
      merchant_policy: null,
      supervision: form.supervision,
      supervision_agency: needsAgency ? (form.agency as "置业担保" | "同策") : null,
      supervision_agency_name: null,
    };
    const result = await run(async () => mapApiOrder(await createOrder(payload)));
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
            ? `预约单 ${nextOrder.appointmentNo ?? nextOrder.key} 已生成，${failed} 份资料上传失败，可在派单页补充。`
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
      else if (field === "commercial_loan_amount") mapped.commercialAmount = message;
      else if (field === "fund_loan_amount") mapped.fundAmount = message;
      else if (field === "loan_amount") mapped.amount = message;
      else if (field === "appointment_date") mapped.signDate = message;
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
    }
    setErrors(mapped);
  }

  function reset() {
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
            <p className="rounded-[7px] border border-primary-border bg-[#fff9f8] px-3 py-2 text-[10px] leading-[1.55] text-[#990000]">
              {submitError}
            </p>
          ) : null}
          <FormSection index={1} title="签单基础" hint="预约信息与销售归属">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="预计签单日期" htmlFor="new-sign-date" required error={errors.signDate}>
                <Input id="new-sign-date" type="date" value={form.signDate} onChange={(event) => update("signDate", event.target.value)} aria-invalid={Boolean(errors.signDate)} />
              </Field>
              <Field label="预计签单时间" htmlFor="new-sign-time" required error={errors.signTime}>
                <Input id="new-sign-time" type="time" value={form.signTime} onChange={(event) => update("signTime", event.target.value)} aria-invalid={Boolean(errors.signTime)} />
              </Field>
            </div>
            <Field label="签单地址" htmlFor="new-address" error={errors.address}>
              <Input id="new-address" value={form.address} onChange={(event) => update("address", event.target.value)} maxLength={200} placeholder="填写预约签单的详细地址" aria-invalid={Boolean(errors.address)} />
            </Field>
            {lookupFailed ? (
              <p className="rounded-[7px] border border-status-danger/30 bg-status-danger/5 px-3 py-2 text-[10px] text-status-danger">
                商户门店/经纪人数据加载失败，暂不能提交报单，请刷新后重试。
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="签单门店" htmlFor="new-store" error={errors.storeId}>
                <div className="flex items-stretch gap-2">
                  <div className="min-w-0 flex-1">
                    <StoreCombobox
                      id="new-store"
                      stores={storeOptions}
                      value={form.storeId}
                      onChange={selectStore}
                      invalid={Boolean(errors.storeId)}
                    />
                  </div>
                  {canCreateStore ? (
                    <QuickCreateStoreButton
                      currentUserId={salesId}
                      currentUserName={salesName}
                      owners={storeOwners}
                      lockOwner={lockStoreOwner}
                      disabled={lookupFailed}
                      onCreated={handleStoreCreated}
                    />
                  ) : null}
                </div>
              </Field>
              <Field
                label="销售人"
                htmlFor="new-sales"
                required
                error={errors.salesId}
                description={salesOptionsFailed ? "员工列表加载失败，仅可选择本人" : "默认本人，可选择其他有报单权限的员工"}
              >
                <Select
                  id="new-sales"
                  controlSize="form"
                  value={form.salesId ?? ""}
                  onChange={(event) => update("salesId", Number(event.target.value) || null)}
                  aria-invalid={Boolean(errors.salesId)}
                >
                  {salesPeople.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="对接经纪人" htmlFor="new-agent" description="按门店联动" error={errors.agentId}>
                <div className="flex items-stretch gap-2">
                  <div className="min-w-0 flex-1">
                    <Select id="new-agent" controlSize="form" value={form.agentId ?? ""} onChange={(event) => changeAgent(event.target.value)} aria-invalid={Boolean(errors.agentId)}>
                      <option value="">{form.storeId === null ? "请先选择签单门店" : "请选择经纪人"}</option>
                      {storeAgents.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </Select>
                  </div>
                  {canCreateAgent ? (
                    <QuickCreateAgentButton
                      store={store ?? null}
                      disabled={lookupFailed}
                      onCreated={handleAgentCreated}
                    />
                  ) : null}
                </div>
              </Field>
              <Field label="对接人电话" htmlFor="new-agent-phone" description="随经纪人档案自动更新">
                <Input id="new-agent-phone" value={selectedAgent?.phone ?? ""} placeholder={form.agentId ? "经纪人未维护电话" : "选择经纪人后带出"} readOnly aria-readonly />
              </Field>
            </div>
          </FormSection>

          <FormSection index={2} title="按揭需求" hint="金额为万元">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="合同价（万元）" htmlFor="new-contract" error={errors.contractAmount}>
                <div className="flex items-stretch">
                  <Input id="new-contract" type="number" min={0} value={form.contractAmount} onChange={(event) => update("contractAmount", event.target.value)} className="rounded-r-none" aria-invalid={Boolean(errors.contractAmount)} />
                  <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-3 text-[11px] text-muted-foreground">万</span>
                </div>
              </Field>
              {form.loanMethod === "组合贷" ? (
                <>
                  <Field label="商贷金额（万元）" htmlFor="new-commercial" error={errors.commercialAmount}>
                    <Input
                      id="new-commercial"
                      type="number"
                      min={0}
                      value={form.commercialAmount}
                      onChange={(event) => update("commercialAmount", event.target.value)}
                      aria-invalid={Boolean(errors.commercialAmount)}
                    />
                  </Field>
                  <Field label="公积金金额（万元）" htmlFor="new-fund" error={errors.fundAmount}>
                    <Input
                      id="new-fund"
                      type="number"
                      min={0}
                      value={form.fundAmount}
                      onChange={(event) => update("fundAmount", event.target.value)}
                      aria-invalid={Boolean(errors.fundAmount)}
                    />
                  </Field>
                  <p className="text-[10px] text-muted-foreground sm:col-span-2">
                    合计 {formatWan(Number(form.commercialAmount || 0) + Number(form.fundAmount || 0))} 万，自动生成贷款总额
                  </p>
                </>
              ) : (
                <Field label="贷款金额（万元）" htmlFor="new-amount" error={errors.amount}>
                  <div className="flex items-stretch">
                    <Input id="new-amount" type="number" min={0} value={form.amount} onChange={(event) => update("amount", event.target.value)} className="rounded-r-none" aria-invalid={Boolean(errors.amount)} />
                    <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-3 text-[11px] text-muted-foreground">万</span>
                  </div>
                </Field>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 rounded-[8px] bg-[#fbf9f7] px-3 py-2 text-[10px]">
              <span className="text-muted-foreground">首付测算</span>
              <span className="font-semibold text-foreground">
                {formatWan(Math.max(0, Number(form.contractAmount) - (form.loanMethod === "组合贷" ? Number(form.commercialAmount || 0) + Number(form.fundAmount || 0) : Number(form.amount))))} 万 ·{" "}
                {Number(form.contractAmount) > 0 ? (((Number(form.contractAmount) - (form.loanMethod === "组合贷" ? Number(form.commercialAmount || 0) + Number(form.fundAmount || 0) : Number(form.amount))) / Number(form.contractAmount)) * 100).toFixed(1) : "0.0"}%
              </span>
            </div>
            <p className="flex items-start gap-1.5 text-[9px] text-muted-foreground">
              <Info aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              首付 = 合同价 − 贷款金额，最终首付比例与可贷金额以银行审批为准。
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">贷款方式</p>
                <Segment options={LOAN_METHODS} value={form.loanMethod} onChange={(value) => update("loanMethod", value as LoanMethod)} />
                {errors.loanMethod ? <p className="mt-1 text-[9px] text-status-danger">{errors.loanMethod}</p> : null}
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">贷款套数</p>
                <Segment options={["首套", "二套"]} value={form.loanCount} onChange={(value) => update("loanCount", value as LoanCount)} />
                {errors.loanCount ? <p className="mt-1 text-[9px] text-status-danger">{errors.loanCount}</p> : null}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">多孩家庭</p>
                <Segment options={["是", "否"]} value={form.multiChild ? "是" : "否"} onChange={(value) => update("multiChild", value === "是")} />
              </div>
              <Field
                label="意向银行"
                htmlFor="new-intent"
                description={bankOptionsFailed ? "银行库加载失败，刷新页面重试；可先留空" : "选填 · 来自启用中的合作银行，最终以派单为准"}
              >
                <Select
                  id="new-intent"
                  controlSize="form"
                  value={form.intentBankId}
                  onChange={(event) => update("intentBankId", event.target.value)}
                  disabled={bankOptionsFailed}
                >
                  <option value="">
                    {bankOptionsFailed ? "银行库加载失败" : banks.length ? "请选择银行" : "暂无可选银行"}
                  </option>
                  {banks.map((item) => <option key={item.id} value={item.id}>{item.short_name}</option>)}
                </Select>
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
          </FormSection>

          <CustomerInfoSection
            value={{
              clientName: form.clientName,
              clientIdCard: form.clientIdCard,
              clientPhone: form.clientPhone,
              marriage: form.marriage,
              work: form.work,
            }}
            errors={errors}
            onChange={changeCustomer}
            pending={pendingAttachments}
            canUpload={canAttach}
            onPickPending={pickPending}
            onRemovePending={removePending}
          />

          <FormSection index={4} title="备注" hint="选填">
            <Field label="特殊情况备注" htmlFor="new-remark" description={`选填 · ${form.remark.length}/200`}>
              <Textarea id="new-remark" maxLength={200} rows={3} value={form.remark} onChange={(event) => update("remark", event.target.value)} placeholder="例如：客户希望周末签约，或需要提前准备特定材料。" />
            </Field>
          </FormSection>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">提交后生成预约单，不生成正式订单编号；签单确认后才生成。</p>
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
        />
      </div>
    </div>
  );
}
