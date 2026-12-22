"use client";

import { useRef, useState } from "react";

import { useToast } from "@/components/custom/toast";
import { bankName } from "@/lib/orders/presentation";
import { createOrder, fetchOrder, mapApiOrder, toYuan, uploadAttachmentRequest, type ApiOrderCreate } from "@/lib/orders/api";
import { optionalYuan } from "@/lib/orders/money";
import { useSubmission } from "@/lib/orders/use-submission";
import type { AgentOption, StoreOption } from "@/lib/orders/store-options";
import { useQuickCreateOptions } from "@/components/custom/orders/use-new-order-quick-create";
import {
  NewOrderAside,
  NewOrderHeader,
  NewOrderStages,
  NewOrderSuccess,
} from "@/components/custom/orders/new-order-parts";
import type { BranchOption } from "@/components/custom/orders/branch-combobox";
import type { SupervisionPatch } from "@/components/custom/orders/supervision-field";
import {
  type AttachmentSlot,
  type PendingAttachment,
} from "@/components/custom/orders/order-attachment-slots";
import type { CustomerInfoValue } from "@/components/custom/orders/order-customer-fields";
import type { LoanCount, LoanMethod, Order } from "@/lib/orders/types";
import type { MerchantOwnerOption } from "@/lib/api/merchant";
import {
  FIELD_FOCUS,
  INITIAL_FORM,
  type BankOption,
  type FieldErrors,
  type FormState,
  type SalesOption,
} from "@/components/custom/orders/new-order-form";
import {
  mapNewOrderServerErrors,
  validateNewOrderForm,
} from "@/components/custom/orders/new-order-validation";
import { NewOrderFormPanels } from "@/components/custom/orders/new-order-form-panels";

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

  function updateSupervision(patch: SupervisionPatch) {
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
    const next = validateNewOrderForm({ form, isCombo, isCommercial, needsAgency });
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
    const storeId = form.storeId;
    // 上面的必填校验已拦住空门店；这里收窄类型，避免 spec 生成后 store_id 必填类型报错。
    if (storeId === null) return;

    const contractAmount = Number(form.contractAmount);
    const commercialAmount = Number(form.commercialAmount || 0);
    const fundAmount = Number(form.fundAmount || 0);
    const loanAmount = isCombo ? commercialAmount + fundAmount : Number(form.amount);
    const agent = agentOptions.find((item) => item.id === form.agentId);
    const payload: ApiOrderCreate = {
      appointment_date: form.signDate,
      appointment_time: form.signTime,
      // 064：签单地址报单必填（本地校验已拦截空值）。
      appointment_address: form.address.trim(),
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
    const mapped = mapNewOrderServerErrors(result.fieldErrors ?? {}, isCombo);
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
          <NewOrderFormPanels
            form={form}
            errors={errors}
            update={update}
            selectStore={selectStore}
            selectSales={selectSales}
            changeCustomer={changeCustomer}
            pickPending={pickPending}
            removePending={removePending}
            pendingAttachments={pendingAttachments}
            lookupFailed={lookupFailed}
            salesId={salesId}
            salesName={salesName}
            salesPeople={salesPeople}
            salesOptionsFailed={salesOptionsFailed}
            canCreateStore={canCreateStore}
            canCreateAgent={canCreateAgent}
            storeOwners={storeOwners}
            lockStoreOwner={lockStoreOwner}
            visibleStores={visibleStores}
            canAttach={canAttach}
            storeAgents={storeAgents}
            selectedAgent={selectedAgent}
            store={store}
            handleStoreCreated={handleStoreCreated}
            handleAgentCreated={handleAgentCreated}
            banks={banks}
            bankOptionsFailed={bankOptionsFailed}
            bankComboboxOptions={bankComboboxOptions}
            isCombo={isCombo}
            isCommercial={isCommercial}
            amountLabel={amountLabel}
            mortgageTotal={mortgageTotal}
            onSupervisionChange={updateSupervision}
            submitting={submitting}
            submit={submit}
          />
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
