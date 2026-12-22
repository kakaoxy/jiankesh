"use client";

import { Info } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input } from "@/components/custom/form-controls";
import { formatWan } from "@/lib/orders/presentation";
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
import { SupervisionField, type SupervisionPatch } from "@/components/custom/orders/supervision-field";
import {
  OrderAttachmentSlots,
  type AttachmentSlot,
  type PendingAttachment,
} from "@/components/custom/orders/order-attachment-slots";
import type { MerchantAgentResponse, MerchantOwnerOption, MerchantStoreResponse } from "@/lib/api/merchant";
import type { AgentOption, StoreOption } from "@/lib/orders/store-options";
import type { BankOption, FieldErrors, FormState, SalesOption } from "@/components/custom/orders/new-order-form";
import { REPORT_SLOTS } from "@/components/custom/orders/new-order-form";

export function NewOrderFormPanels({
  form,
  errors,
  update,
  selectStore,
  selectSales,
  changeCustomer,
  pickPending,
  removePending,
  pendingAttachments,
  lookupFailed,
  salesId,
  salesName,
  salesPeople,
  salesOptionsFailed,
  canCreateStore,
  canCreateAgent,
  storeOwners,
  lockStoreOwner,
  visibleStores,
  canAttach,
  storeAgents,
  selectedAgent,
  store,
  handleStoreCreated,
  handleAgentCreated,
  banks,
  bankOptionsFailed,
  bankComboboxOptions,
  isCombo,
  isCommercial,
  amountLabel,
  mortgageTotal,
  onSupervisionChange,
  submitting,
  submit,
}: {
  form: FormState;
  errors: FieldErrors;
  update: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
  selectStore: (storeId: number | null, storeOverride?: StoreOption) => void;
  selectSales: (nextSalesId: number | null) => void;
  changeCustomer: (patch: Partial<CustomerInfoValue>) => void;
  pickPending: (slot: AttachmentSlot, file: File) => void;
  removePending: (id: string) => void;
  pendingAttachments: PendingAttachment[];
  lookupFailed: boolean;
  salesId: number;
  salesName: string;
  salesPeople: SalesOption[];
  salesOptionsFailed: boolean;
  canCreateStore: boolean;
  canCreateAgent: boolean;
  storeOwners: MerchantOwnerOption[];
  lockStoreOwner: boolean;
  visibleStores: StoreOption[];
  canAttach: boolean;
  storeAgents: AgentOption[];
  selectedAgent: AgentOption | null;
  store: StoreOption | undefined;
  handleStoreCreated: (created: MerchantStoreResponse, message: string) => void;
  handleAgentCreated: (created: MerchantAgentResponse, message: string) => void;
  banks: BankOption[];
  bankOptionsFailed: boolean;
  bankComboboxOptions: BranchOption[];
  isCombo: boolean;
  isCommercial: boolean;
  amountLabel: string;
  mortgageTotal: number;
  onSupervisionChange: (patch: SupervisionPatch) => void;
  submitting: boolean;
  submit: () => void | Promise<void>;
}) {
  return (
    <>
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
          required
          placeholder="填写预约签单的详细地址"
          description="必填；选择签单门店后，地址为空时自动带出门店地址"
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
          onChange={onSupervisionChange}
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
        <ActionButton onClick={() => void submit()} disabled={submitting || lookupFailed}>
          {submitting ? "提交中…" : "提交报单"}
        </ActionButton>
      </div>
    </>
  );
}
