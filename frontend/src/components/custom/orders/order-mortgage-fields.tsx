"use client";

import { LOAN_COUNTS, LOAN_METHODS } from "@/lib/orders/options";
import type { LoanCount, LoanMethod } from "@/lib/orders/types";

import { MoneyField, Segment } from "./order-form-fields";

export function ContractAmountField({
  idPrefix,
  value,
  onChange,
  error,
  label = "合同价（万元）",
  required = false,
}: {
  idPrefix: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  label?: string;
  required?: boolean;
}) {
  return (
    <MoneyField
      id={`${idPrefix}-contract`}
      label={label}
      value={value}
      onChange={onChange}
      error={error}
      required={required}
    />
  );
}

export function LoanMethodField({
  idPrefix = "mortgage",
  value,
  onChange,
  error,
  required = false,
}: {
  idPrefix?: string;
  value: LoanMethod | "";
  onChange: (value: LoanMethod) => void;
  error?: string;
  required?: boolean;
}) {
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium text-foreground">
        贷款方式
        {required ? (
          <span aria-hidden="true" className="ml-[2px] text-primary">
            *
          </span>
        ) : null}
      </p>
      <Segment
        id={`${idPrefix}-loan-method`}
        ariaLabel="贷款方式"
        options={LOAN_METHODS}
        value={value}
        onChange={(next) => onChange(next as LoanMethod)}
      />
      {error ? <p className="mt-1 text-[12px] text-status-danger">{error}</p> : null}
    </div>
  );
}

export function LoanCountField({
  idPrefix = "mortgage",
  value,
  onChange,
  error,
}: {
  idPrefix?: string;
  value: LoanCount | "";
  onChange: (value: LoanCount) => void;
  error?: string;
}) {
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium text-foreground">贷款套数</p>
      <Segment
        id={`${idPrefix}-loan-count`}
        ariaLabel="贷款套数"
        options={LOAN_COUNTS}
        value={value}
        onChange={(next) => onChange(next as LoanCount)}
      />
      {error ? <p className="mt-1 text-[12px] text-status-danger">{error}</p> : null}
    </div>
  );
}

export function LoanAmountFields({
  idPrefix,
  isCombo,
  amount,
  commercialAmount,
  fundAmount,
  onAmountChange,
  onCommercialChange,
  onFundChange,
  amountError,
  commercialError,
  fundError,
  amountLabel = "贷款金额（万元）",
  amountRequired = false,
  commercialRequired = false,
  fundRequired = false,
}: {
  idPrefix: string;
  isCombo: boolean;
  amount: string;
  commercialAmount: string;
  fundAmount: string;
  onAmountChange: (value: string) => void;
  onCommercialChange: (value: string) => void;
  onFundChange: (value: string) => void;
  amountError?: string;
  commercialError?: string;
  fundError?: string;
  amountLabel?: string;
  amountRequired?: boolean;
  commercialRequired?: boolean;
  fundRequired?: boolean;
}) {
  if (!isCombo) {
    return (
      <MoneyField
        id={`${idPrefix}-amount`}
        label={amountLabel}
        value={amount}
        onChange={onAmountChange}
        error={amountError}
        required={amountRequired}
      />
    );
  }
  return (
    <>
      <MoneyField
        id={`${idPrefix}-commercial`}
        label="商贷金额（万元）"
        value={commercialAmount}
        onChange={onCommercialChange}
        error={commercialError}
        required={commercialRequired}
      />
      <MoneyField
        id={`${idPrefix}-fund`}
        label="公积金金额（万元）"
        value={fundAmount}
        onChange={onFundChange}
        error={fundError}
        required={fundRequired}
      />
    </>
  );
}

export function MultiChildField({
  idPrefix = "mortgage",
  value,
  onChange,
}: {
  idPrefix?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium text-foreground">多孩家庭</p>
      <Segment
        id={`${idPrefix}-multi-child`}
        ariaLabel="多孩家庭"
        options={["是", "否"]}
        value={value ? "是" : "否"}
        onChange={(next) => onChange(next === "是")}
      />
    </div>
  );
}
