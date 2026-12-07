"use client";

import { InfoGrid } from "@/components/custom/orders/order-ui";
import {
  ContractAmountField,
  LoanAmountFields,
  LoanCountField,
  LoanMethodField,
  MultiChildField,
} from "@/components/custom/orders/order-mortgage-fields";
import { SignConfirmSection } from "@/components/custom/orders/sign-confirm-section";
import { formatWan } from "@/lib/orders/presentation";
import type { FieldErrors, SignFormState } from "@/lib/orders/sign-form";

export function SignConfirmLoanPanel({
  form,
  errors,
  editing,
  onEdit,
  onCancel,
  onSave,
  disabled,
  patch,
  clearError,
}: {
  form: SignFormState;
  errors: FieldErrors;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  disabled: boolean;
  patch: (next: Partial<SignFormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
}) {
  const isCombo = form.loanMethod === "组合贷";
  const contractValue = Number(form.contractAmount) || 0;
  const loanValue = isCombo
    ? (Number(form.commercialAmount) || 0) + (Number(form.fundAmount) || 0)
    : Number(form.loanAmount) || 0;

  return (
    <SignConfirmSection
      block="loan"
      hint="按揭金额为万元 · 组合贷拆分商贷与公积金"
      editing={editing}
      disabled={disabled}
      onEdit={onEdit}
      onCancel={onCancel}
      onSave={onSave}
    >
      {editing ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <ContractAmountField
              idPrefix="sign"
              value={form.contractAmount}
              onChange={(value) => {
                patch({ contractAmount: value });
                clearError("contractAmount");
              }}
              error={errors.contractAmount}
            />
            <LoanMethodField
              idPrefix="sign"
              value={form.loanMethod}
              onChange={(value) => {
                patch({ loanMethod: value });
                clearError("loanMethod");
              }}
              error={errors.loanMethod}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <LoanCountField
              idPrefix="sign"
              value={form.loanCount}
              onChange={(value) => {
                patch({ loanCount: value });
                clearError("loanCount");
              }}
              error={errors.loanCount}
            />
            <MultiChildField
              idPrefix="sign"
              value={form.multiChild}
              onChange={(value) => patch({ multiChild: value })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <LoanAmountFields
              idPrefix="sign"
              isCombo={isCombo}
              amount={form.loanAmount}
              commercialAmount={form.commercialAmount}
              fundAmount={form.fundAmount}
              onAmountChange={(value) => {
                patch({ loanAmount: value });
                clearError("loanAmount");
              }}
              onCommercialChange={(value) => {
                patch({ commercialAmount: value });
                clearError("commercialAmount");
              }}
              onFundChange={(value) => {
                patch({ fundAmount: value });
                clearError("fundAmount");
              }}
              amountLabel="申请金额（万元）"
              amountError={errors.loanAmount}
              commercialError={errors.commercialAmount}
              fundError={errors.fundAmount}
            />
          </div>
          {isCombo ? (
            <p className="text-[10px] text-muted-foreground">
              合计 {formatWan(loanValue)} 万，自动生成申请总额
            </p>
          ) : null}
        </div>
      ) : (
        <InfoGrid
          columns={3}
          items={[
            { label: "合同价", value: `${formatWan(contractValue)} 万` },
            { label: "贷款方式", value: form.loanMethod || "—" },
            { label: "贷款套数", value: form.loanCount || "—" },
            { label: "是否多孩家庭", value: form.multiChild ? "是" : "否" },
            {
              label: "申请金额",
              value: isCombo
                ? `商贷 ${formatWan(Number(form.commercialAmount) || 0)} 万 / 公积金 ${formatWan(Number(form.fundAmount) || 0)} 万（合计 ${formatWan(loanValue)} 万）`
                : `${formatWan(loanValue)} 万`,
            },
            {
              label: "首付比例",
              value: `${
                contractValue > 0
                  ? Math.round(((contractValue - loanValue) / contractValue) * 100)
                  : 0
              }%`,
            },
          ]}
        />
      )}
    </SignConfirmSection>
  );
}
