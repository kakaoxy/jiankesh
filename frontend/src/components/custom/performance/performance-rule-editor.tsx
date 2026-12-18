"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import { FINANCE_INPUT_CLASS, FinanceSelect } from "@/components/custom/finance/finance-ui";
import type {
  PerformanceRuleData,
  PerformanceRuleUpdateRequest,
} from "@/lib/api/performance";
import { cn } from "@/lib/utils";

import {
  decimalPlaces,
  isDecimalInput,
  wanInputToYuanRaw,
  yuanInputToWan,
} from "./performance-shared";

export type RuleTierDraft = { upTo: string; rate: string };
export type RuleDraft = {
  effectiveMonth: string;
  expectedUpdatedAt: string | null;
  tiers: RuleTierDraft[];
  followerThreshold: string;
  followerFixed: string;
  followerOverRate: string;
  receptionistCost: string;
  managerRate: string;
};
export type RuleDraftErrors = Record<string, string>;

function cleanInputMoney(raw: string): string {
  return raw.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

function blankTiers(): RuleTierDraft[] {
  return Array.from({ length: 4 }, () => ({ upTo: "", rate: "" }));
}

export function blankRuleDraft(effectiveMonth: string): RuleDraft {
  return {
    effectiveMonth,
    expectedUpdatedAt: null,
    tiers: blankTiers(),
    followerThreshold: "",
    followerFixed: "",
    followerOverRate: "",
    receptionistCost: "",
    managerRate: "",
  };
}

export function draftFromRule(
  rule: PerformanceRuleData,
  effectiveMonth: string,
  expectedUpdatedAt: string | null,
): RuleDraft {
  const tiers = blankTiers();
  rule.sales_tiers.forEach((tier, index) => {
    if (index < 4) {
      tiers[index] = {
        upTo: tier.up_to_amount === null ? "" : yuanInputToWan(String(tier.up_to_amount)),
        rate: cleanInputMoney(String(tier.rate)),
      };
    }
  });
  return {
    effectiveMonth,
    expectedUpdatedAt,
    tiers,
    followerThreshold: yuanInputToWan(String(rule.follower_threshold_amount)),
    followerFixed: cleanInputMoney(String(rule.follower_fixed_amount)),
    followerOverRate: cleanInputMoney(String(rule.follower_over_rate)),
    receptionistCost: cleanInputMoney(String(rule.receptionist_amount)),
    managerRate: cleanInputMoney(String(rule.manager_rate)),
  };
}


export function validateRuleDraft(draft: RuleDraft): {
  payload?: PerformanceRuleUpdateRequest;
  errors: RuleDraftErrors;
} {
  const errors: RuleDraftErrors = {};
  if (!draft.effectiveMonth) errors.effective_month = "请选择生效签单月";
  const rows = draft.tiers.map((tier) => ({
    upTo: tier.upTo.trim(),
    rate: tier.rate.trim(),
  }));
  let lastFilled = -1;
  rows.forEach((row, index) => {
    if (row.upTo || row.rate) lastFilled = index;
  });
  const tiers: PerformanceRuleUpdateRequest["sales_tiers"] = [];
  let previousUpperWan: number | null = null;
  for (let index = 0; index <= lastFilled; index += 1) {
    const row = rows[index];
    const isLast = index === lastFilled;
    if (!row.rate) {
      errors.sales_tiers = `第 ${index + 1} 档的点数（万）必填`;
      break;
    }
    if (
      !isDecimalInput(row.rate) ||
      decimalPlaces(row.rate) > 2 ||
      Number(row.rate) > 999.99
    ) {
      errors.sales_tiers = `第 ${index + 1} 档的点数必须是 0–999.99 的数字，最多 2 位小数`;
      break;
    }
    if (isLast) {
      if (row.upTo) {
        errors.sales_tiers = "最后一档不设上限，上限请留空";
        break;
      }
    } else if (!row.upTo) {
      errors.sales_tiers = `第 ${index + 1} 档的签单商贷金额上限必填（万元）`;
      break;
    } else if (
      !isDecimalInput(row.upTo) ||
      decimalPlaces(row.upTo) > 6 ||
      Number(row.upTo) <= 0
    ) {
      errors.sales_tiers = `第 ${index + 1} 档的上限必须大于 0，金额最多 6 位小数（万元）`;
      break;
    } else if (Number(wanInputToYuanRaw(row.upTo)) >= 999999999999.99) {
      errors.sales_tiers = `第 ${index + 1} 档的上限金额过大（需小于 999,999,999,999.99 元）`;
      break;
    } else if (previousUpperWan !== null && Number(row.upTo) <= previousUpperWan) {
      errors.sales_tiers = "销售阶梯上限必须逐档递增";
      break;
    } else {
      previousUpperWan = Number(row.upTo);
    }
    tiers.push({
      up_to_amount: isLast ? null : wanInputToYuanRaw(row.upTo),
      rate: row.rate,
    });
  }
  const checkWanAmount = (
    field: keyof RuleDraft,
    key: string,
    message: string,
    allowZero: boolean,
    tooLargeMessage: string,
  ) => {
    const value = String(draft[field]).trim();
    if (!value || !isDecimalInput(value) || decimalPlaces(value) > 6) {
      errors[key] = message;
      return;
    }
    if (!allowZero && Number(value) <= 0) {
      errors[key] = message;
      return;
    }
    const yuanText = wanInputToYuanRaw(value);
    if (!yuanText || Number(yuanText) >= 999999999999.99) {
      errors[key] = tooLargeMessage;
    }
  };
  const checkMoney = (
    field: keyof RuleDraft,
    key: string,
    message: string,
    allowZero: boolean,
    tooLargeMessage: string,
  ) => {
    const value = String(draft[field]).trim();
    if (!value || !isDecimalInput(value) || decimalPlaces(value) > 2) {
      errors[key] = message;
      return;
    }
    if (!allowZero && Number(value) <= 0) {
      errors[key] = message;
      return;
    }
    if (Number(value) >= 999999999999.99) errors[key] = tooLargeMessage;
  };
  const checkRate = (field: keyof RuleDraft, key: string, message: string) => {
    const value = String(draft[field]).trim();
    if (
      !value ||
      !isDecimalInput(value) ||
      decimalPlaces(value) > 2 ||
      Number(value) > 999.99
    ) {
      errors[key] = message;
    }
  };
  checkWanAmount(
    "followerThreshold",
    "follower_threshold_amount",
    "跟单门槛必须大于 0，金额最多 6 位小数（万元）",
    false,
    "跟单门槛金额过大（需小于 999,999,999,999.99 元）",
  );
  checkMoney(
    "followerFixed",
    "follower_fixed_amount",
    "门槛内固定额必须是非负金额（元），最多 2 位小数",
    true,
    "门槛内固定额金额过大（需小于 999,999,999,999.99 元）",
  );
  checkRate(
    "followerOverRate",
    "follower_over_rate",
    "超门槛点数必须是 0–999.99 的数字（万），最多 2 位小数",
  );
  checkMoney(
    "receptionistCost",
    "receptionist_amount",
    "接待人每单定额必须是非负金额（元），最多 2 位小数",
    true,
    "接待人每单定额金额过大（需小于 999,999,999,999.99 元）",
  );
  checkRate(
    "managerRate",
    "manager_rate",
    "管理佣金点数必须是 0–999.99 的数字（万），最多 2 位小数",
  );
  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    payload: {
      expected_updated_at: draft.expectedUpdatedAt,
      sales_tiers: tiers,
      follower_threshold_amount: wanInputToYuanRaw(draft.followerThreshold),
      follower_fixed_amount: draft.followerFixed.trim(),
      follower_over_rate: draft.followerOverRate.trim(),
      receptionist_amount: draft.receptionistCost.trim(),
      manager_rate: draft.managerRate.trim(),
    },
  };
}

export function buildRulePayload(draft: RuleDraft): {
  payload: PerformanceRuleUpdateRequest | null;
  errors: RuleDraftErrors;
} {
  const result = validateRuleDraft(draft);
  return { payload: result.payload ?? null, errors: result.errors };
}

export function PerformanceRuleEditor({
  draft,
  monthOptions,
  saving,
  monthSwitching,
  error,
  fieldErrors,
  onFieldChange,
  onTierChange,
  onEffectiveMonthChange,
  onSave,
  onCancel,
}: {
  draft: RuleDraft;
  monthOptions: { value: string; label: string }[];
  saving: boolean;
  monthSwitching: boolean;
  error: string;
  fieldErrors: RuleDraftErrors;
  onFieldChange: (field: keyof RuleDraft, value: string) => void;
  onTierChange: (index: number, field: keyof RuleTierDraft, value: string) => void;
  onEffectiveMonthChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const tiersError = fieldErrors.sales_tiers ?? fieldErrors.rate ?? fieldErrors.up_to_amount;
  const inputsDisabled = saving || monthSwitching;
  return (
    <div className="mt-4 rounded-[12px] border border-border bg-surface-group p-[18px]">
      <h3 className="m-0 mb-3 text-[14px] leading-5 font-semibold text-foreground">
        编辑核算规则 · 保存为新版本
      </h3>
      <div className="mb-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <Field label="生效签单月" error={fieldErrors.effective_month}>
          <FinanceSelect
            value={draft.effectiveMonth}
            onChange={onEffectiveMonthChange}
            options={monthOptions}
            ariaLabel="生效签单月"
            className="w-full"
            disabled={inputsDisabled || monthOptions.length === 0}
          />
          <p className="mt-1 mb-0 text-[12px] leading-[17px] text-muted-foreground">
            只影响该月及之后、且尚未被下一版本覆盖的签单月。首次保存的生效月就是起点，早于该月不回填。
          </p>
          {monthSwitching ? (
            <p role="status" className="mt-1 mb-0 text-[12px] leading-[17px] text-muted-foreground">
              正在加载该生效月的规则…
            </p>
          ) : null}
        </Field>
        <Field label="管理佣金点数（万）" error={fieldErrors.manager_rate} htmlFor="rule-manager-rate">
          <input
            id="rule-manager-rate"
            className={cn(FINANCE_INPUT_CLASS, fieldErrors.manager_rate && "border-destructive")}
            type="number"
            min="0"
            step="0.01"
            value={draft.managerRate}
            onChange={(event) => onFieldChange("managerRate", event.target.value)}
            disabled={inputsDisabled}
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[12px] leading-[17px] font-semibold text-muted-foreground">
          销售阶梯（个人签单月分摊金额，全额跳档）
        </span>
        <span className="text-[12px] leading-[17px] text-muted-foreground">
          固定 4 档，可填 0–4 档有效；从第 1 档连续填写，最后一档上限留空
        </span>
      </div>
      <div className="mt-2 mb-2 grid grid-cols-[26px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
        <span />
        <span className="text-[12px] leading-[17px] font-semibold text-muted-foreground">
          该档上限（万元）
        </span>
        <span className="text-[12px] leading-[17px] font-semibold text-muted-foreground">
          点数（万）
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {draft.tiers.map((tier, index) => (
          <div
            key={index}
            className="grid grid-cols-[26px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2"
          >
            <span className="font-mono text-[12px] text-muted-foreground">{index + 1}</span>
            <input
              className={cn(FINANCE_INPUT_CLASS, tiersError && "border-destructive")}
              type="number"
              min="0"
              step="0.000001"
              value={tier.upTo}
              placeholder={index === 0 ? "无上限（留空）或例如 1000" : "无上限（留空）"}
              aria-label={`第 ${index + 1} 档累计上限（万元）`}
              onChange={(event) => onTierChange(index, "upTo", event.target.value)}
              disabled={inputsDisabled}
            />
            <input
              className={cn(FINANCE_INPUT_CLASS, tiersError && "border-destructive")}
              type="number"
              min="0"
              step="0.01"
              value={tier.rate}
              aria-label={`第 ${index + 1} 档点数（万）`}
              onChange={(event) => onTierChange(index, "rate", event.target.value)}
              disabled={inputsDisabled}
            />
          </div>
        ))}
      </div>
      {tiersError ? (
        <p role="alert" className="mt-2 mb-0 text-[12px] leading-[18px] text-danger-deep">
          {tiersError}
        </p>
      ) : null}

      <div className="mt-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <Field label="跟单门槛（万元）" error={fieldErrors.follower_threshold_amount} htmlFor="rule-follower-threshold">
          <input
            id="rule-follower-threshold"
            className={cn(FINANCE_INPUT_CLASS, fieldErrors.follower_threshold_amount && "border-destructive")}
            type="number"
            min="0"
            step="0.000001"
            value={draft.followerThreshold}
            onChange={(event) => onFieldChange("followerThreshold", event.target.value)}
            disabled={inputsDisabled}
          />
        </Field>
        <Field label="门槛内固定额（元）" error={fieldErrors.follower_fixed_amount} htmlFor="rule-follower-fixed">
          <input
            id="rule-follower-fixed"
            className={cn(FINANCE_INPUT_CLASS, fieldErrors.follower_fixed_amount && "border-destructive")}
            type="number"
            min="0"
            step="0.01"
            value={draft.followerFixed}
            onChange={(event) => onFieldChange("followerFixed", event.target.value)}
            disabled={inputsDisabled}
          />
        </Field>
        <Field label="超门槛点数（万）" error={fieldErrors.follower_over_rate} htmlFor="rule-follower-rate">
          <input
            id="rule-follower-rate"
            className={cn(FINANCE_INPUT_CLASS, fieldErrors.follower_over_rate && "border-destructive")}
            type="number"
            min="0"
            step="0.01"
            value={draft.followerOverRate}
            onChange={(event) => onFieldChange("followerOverRate", event.target.value)}
            disabled={inputsDisabled}
          />
        </Field>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <Field label="接待人每单定额 / 跟单扣款（元）" error={fieldErrors.receptionist_amount} htmlFor="rule-reception-cost">
          <input
            id="rule-reception-cost"
            className={cn(FINANCE_INPUT_CLASS, fieldErrors.receptionist_amount && "border-destructive")}
            type="number"
            min="0"
            step="0.01"
            value={draft.receptionistCost}
            onChange={(event) => onFieldChange("receptionistCost", event.target.value)}
            disabled={inputsDisabled}
          />
        </Field>
      </div>
      {error ? (
        <p role="alert" className="mt-3 mb-0 rounded-[6px] bg-danger-soft px-3 py-2 text-[12px] leading-[18px] text-danger-deep">
          {error}
        </p>
      ) : null}
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <ActionButton onClick={onSave} disabled={inputsDisabled}>
          {saving ? "正在保存…" : monthSwitching ? "正在加载该月规则…" : "保存为规则版本"}
        </ActionButton>
        <ActionButton variant="secondary" onClick={onCancel} disabled={saving}>
          取消编辑
        </ActionButton>
      </div>
    </div>
  );
}

function Field({
  label,
  error,
  children,
  htmlFor,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
  htmlFor?: string;
}) {
  return (
    <label className="block min-w-0" htmlFor={htmlFor}>
      <span className="mb-1.5 block text-[12px] leading-[17px] font-semibold text-muted-foreground">
        {label}
      </span>
      {children}
      {error ? (
        <span role="alert" className="mt-1 block text-[12px] leading-[18px] text-danger-deep">
          {error}
        </span>
      ) : null}
    </label>
  );
}
