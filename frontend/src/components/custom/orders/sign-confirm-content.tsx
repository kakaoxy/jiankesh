"use client";

import { ActionButton } from "@/components/custom/action-button";
import {
  OrderScreenHeader,
  OrderStepper,
  Pill,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import type { DispatchBranch } from "@/components/custom/orders/dispatch-screen";
import { SignConfirmAside, SignConfirmDialog } from "@/components/custom/orders/sign-confirm-aside";
import { SignConfirmBasicPanel } from "@/components/custom/orders/sign-confirm-basic-panel";
import { SignConfirmLoanPanel } from "@/components/custom/orders/sign-confirm-loan-panel";
import { SignConfirmCustomerPanel } from "@/components/custom/orders/sign-confirm-customer-panel";
import { SignConfirmInstitutionPanel } from "@/components/custom/orders/sign-confirm-institution-panel";
import { SignConfirmPolicyCostPanel } from "@/components/custom/orders/sign-confirm-policy-cost-panel";
import type { AgentOption, StoreOption } from "@/lib/orders/store-options";
import type { Order } from "@/lib/orders/types";
import type {
  EditBlock,
  FieldErrors,
  SignFormState,
  SignPolicyForm,
  SignPolicyStatus,
} from "@/lib/orders/sign-form";

export type SignSectionProps = {
  editing: boolean;
  disabled: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
};

export function SignConfirmContent({
  order,
  form,
  errors,
  submitting,
  submitError,
  stores,
  agents,
  salesOptions,
  identityError,
  branches,
  officersError,
  selectedBranchId,
  selectedOfficerId,
  onBranchChange,
  onOfficerChange,
  patch,
  clearError,
  policyForm,
  onPolicyChange,
  policyError,
  onPolicyStatus,
  baseAmountWan,
  sectionProps,
  editingBlock,
  beginSign,
  canUpload,
  onUploaded,
  bankBranchId,
  policyStatus,
  displayOrderNo,
  financeNo,
  policy,
  costValue,
  loanValue,
  signCommercialValue,
  signFundValue,
  supervisionLabel,
  needsAgency,
  policyEditing,
  onEditOrderNo,
  confirmOpen,
  onConfirmOpenChange,
  confirmSign,
}: {
  order: Order;
  form: SignFormState;
  errors: FieldErrors;
  submitting: boolean;
  submitError: string | null;
  stores: StoreOption[];
  agents: AgentOption[];
  salesOptions: { id: number; name: string }[];
  identityError: boolean;
  branches: DispatchBranch[];
  officersError: boolean;
  selectedBranchId: string | null;
  selectedOfficerId: string | null;
  onBranchChange: (next: string | null) => void;
  onOfficerChange: (next: string | null) => void;
  patch: (next: Partial<SignFormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
  policyForm: SignPolicyForm;
  onPolicyChange: (next: Partial<SignPolicyForm>) => void;
  policyError: string | undefined;
  onPolicyStatus: (next: SignPolicyStatus) => void;
  baseAmountWan: number;
  sectionProps: (block: EditBlock) => SignSectionProps;
  editingBlock: EditBlock | null;
  beginSign: () => void;
  canUpload: boolean;
  onUploaded: () => void;
  bankBranchId: number | null;
  policyStatus: SignPolicyStatus;
  displayOrderNo: string;
  financeNo: string;
  policy: string;
  costValue: number;
  loanValue: number;
  signCommercialValue: number | undefined;
  signFundValue: number | undefined;
  supervisionLabel: string;
  needsAgency: boolean;
  policyEditing: boolean;
  onEditOrderNo: () => void;
  confirmOpen: boolean;
  onConfirmOpenChange: (open: boolean) => void;
  confirmSign: () => void | Promise<void>;
}) {
  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="SIGNING · 签单确认"
        title="签单确认"
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            <span className="font-mono text-[13px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
          </>
        }
        description={`${form.clientName || "未填写"} · ${order.store || "签单门店未登记"} · ${order.bankShort || "银行未登记"}${order.branch ? ` ${order.branch}` : ""} · 预约 ${order.appointmentDate ? `${order.appointmentDate}${order.appointmentTime ? ` ${order.appointmentTime}` : ""}` : "未登记"}`}
        back={{ href: "/orders", label: "返回名册" }}
      />

      <OrderStepper
        steps={[
          { label: "报单", hint: "预约已提交", state: "done" },
          { label: "派单", hint: "机构已分配", state: "done" },
          { label: "签单确认", hint: "待提交", state: "on" },
          { label: "贷款合同审批", hint: "待登记", state: "todo" },
          { label: "放款", hint: "待登记", state: "todo" },
          { label: "完结归档", hint: "待处理", state: "todo" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {submitError ? <WarningBanner>{submitError}</WarningBanner> : null}

          <SignConfirmBasicPanel
            form={form}
            errors={errors}
            {...sectionProps("basic")}
            stores={stores}
            agents={agents}
            salesOptions={salesOptions}
            identityError={identityError}
            patch={patch}
            clearError={clearError}
          />

          <SignConfirmLoanPanel
            form={form}
            errors={errors}
            {...sectionProps("loan")}
            patch={patch}
            clearError={clearError}
          />

          <SignConfirmCustomerPanel
            order={order}
            form={form}
            errors={errors}
            {...sectionProps("customer")}
            canUpload={canUpload}
            onUploaded={onUploaded}
            patch={patch}
            clearError={clearError}
          />

          <SignConfirmInstitutionPanel
            order={order}
            form={form}
            errors={errors}
            {...sectionProps("institution")}
            branches={branches}
            selectedBranchId={selectedBranchId}
            selectedOfficerId={selectedOfficerId}
            onBranchChange={onBranchChange}
            onOfficerChange={onOfficerChange}
            officersError={officersError}
            patch={patch}
            clearError={clearError}
          />

          <SignConfirmPolicyCostPanel
            key={`${bankBranchId ?? "none"}-${form.signDate}`}
            branchId={bankBranchId}
            policyDate={form.signDate}
            policyForm={policyForm}
            onPolicyChange={onPolicyChange}
            policyError={policyError}
            onStatus={onPolicyStatus}
            form={form}
            errors={errors}
            {...sectionProps("policy")}
            baseAmountWan={baseAmountWan}
            patch={patch}
            clearError={clearError}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-4 py-3">
            <p className="text-[12px] text-muted-foreground">
              提交后<strong className="font-semibold text-foreground">订单成立</strong>并生成编号与政策快照，签单信息将锁定。
            </p>
            <div className="flex gap-2">
              <ActionButton onClick={beginSign} disabled={submitting || editingBlock !== null}>
                {editingBlock ? "请先完成当前区块修改" : submitting ? "提交中…" : "提交并生成编号"}
              </ActionButton>
            </div>
          </div>
        </div>

        <SignConfirmAside
          order={order}
          orderNo={displayOrderNo}
          financeNo={financeNo}
          policy={policyStatus.label ?? policy}
          policyTotal={policyStatus.ready ? policyStatus.amount : undefined}
          policyDetail={policyStatus.detail}
          signDate={form.signDate}
          clientName={form.clientName}
          costIncurred={form.costIncurred}
          costValue={costValue}
          address={form.address}
          propertyAddress={form.propertyAddress}
          supervision={supervisionLabel}
          agency={needsAgency ? (form.agency === "其他机构" ? form.otherAgency : form.agency) : ""}
          loanAmount={loanValue}
          commercialAmount={signCommercialValue}
          fundAmount={signFundValue}
          editable={!order.orderNo}
          policyEditing={policyEditing}
          onEditOrderNo={onEditOrderNo}
        />
      </div>

      <SignConfirmDialog
        open={confirmOpen}
        onOpenChange={onConfirmOpenChange}
        order={order}
        orderNo={displayOrderNo}
        signDate={form.signDate}
        propertyAddress={form.propertyAddress}
        clientName={form.clientName}
        costIncurred={form.costIncurred}
        costValue={costValue}
        loanAmount={loanValue}
        commercialAmount={signCommercialValue}
        fundAmount={signFundValue}
        policyDetail={policyStatus.detail}
        onConfirm={confirmSign}
        submitting={submitting}
      />
    </div>
  );
}
