"use client";

import * as React from "react";
import { Check, ChevronDown, Info, Landmark, SlidersHorizontal, Users } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FINANCE_CARD_CLASS,
  FINANCE_SELECT_CLASS,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import type {
  FinanceReminderSettings,
  FinanceReminderSettingsUpdate,
} from "@/lib/api/finance";
import { formatDateTime } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import { DayStepperRow } from "./reminder-day-stepper";
import {
  REMINDER_DEFAULT_ADVANCE_DAYS,
  REMINDER_DEFAULT_BRANCH_DAYS,
  REMINDER_DEFAULT_NON_ADVANCE_DAYS,
  REMINDER_DAYS_ERROR,
  clampStepDays,
  isStepDisabled,
  parseReminderDays,
  reminderExampleDate,
  sanitizeDaysInput,
} from "./reminder-days";
import {
  buildBankInputs,
  mapServerFieldErrors,
  type BankInputs,
  type ServerFieldErrors,
} from "./reminder-form-utils";

export type ReminderSaveResult =
  | { ok: true }
  | { ok: false; fieldErrors?: Record<string, string> };

const RULE_BLOCK_CLASS =
  "flex flex-col gap-2 border-t border-divider-soft pt-4 pb-3.5";

const RULE_COPY_CLASS = "m-0 text-[13px] leading-[18px] text-muted-foreground";
const RULE_EXAMPLE_CLASS =
  "rounded-[6px] border border-border bg-surface-raised px-2.5 py-2 text-[12px] leading-[18px] text-muted-foreground";
const RULE_EXAMPLE_DATE_CLASS =
  "font-mono text-[12px] font-semibold tracking-[-0.02em] text-foreground";

/**
 * 提醒规则卡：员工应付两档（60/90）+ 按签单机构配置回款天数（默认 90）。
 * 输入状态归本卡所有；保存成功后父组件以返回的 settings 替换 data，
 * 本卡随 settings 引用变化重置输入为服务端已生效值。
 */
export function ReminderSettingsCard({
  settings,
  saving,
  onSave,
}: {
  settings: FinanceReminderSettings;
  saving: boolean;
  onSave: (payload: FinanceReminderSettingsUpdate) => Promise<ReminderSaveResult>;
}) {
  const [normInput, setNormInput] = React.useState(() =>
    String(settings.employee_non_advance_days),
  );
  const [advInput, setAdvInput] = React.useState(() =>
    String(settings.employee_advance_days),
  );
  const [bankInputs, setBankInputs] = React.useState<BankInputs>(() =>
    buildBankInputs(settings.branches),
  );
  const [bankOrgId, setBankOrgId] = React.useState<number | null>(
    () => settings.branches[0]?.branch_id ?? null,
  );
  const [serverErrors, setServerErrors] = React.useState<ServerFieldErrors>({});
  const [syncedSettings, setSyncedSettings] = React.useState(settings);

  // 保存成功 / 重新加载后，以服务端已生效值重置输入（保留当前选中的机构，若仍存在）。
  // 使用 React 的「props 变化时调整 state」模式同步，避免 effect 内 setState 造成级联渲染。
  if (syncedSettings !== settings) {
    setSyncedSettings(settings);
    setNormInput(String(settings.employee_non_advance_days));
    setAdvInput(String(settings.employee_advance_days));
    setBankInputs(buildBankInputs(settings.branches));
    setServerErrors({});
    setBankOrgId((current) => {
      if (current !== null && settings.branches.some((branch) => branch.branch_id === current)) {
        return current;
      }
      return settings.branches[0]?.branch_id ?? null;
    });
  }

  const norm = parseReminderDays(normInput);
  const adv = parseReminderDays(advInput);
  const branches = settings.branches;
  const activeBranch =
    branches.find((branch) => branch.branch_id === bankOrgId) ?? branches[0] ?? null;
  const activeOrgId = activeBranch?.branch_id ?? null;
  const activeRaw =
    activeBranch === null
      ? ""
      : (bankInputs[activeBranch.branch_id] ?? String(activeBranch.days));
  const recv = activeBranch === null ? null : parseReminderDays(activeRaw);

  const normInvalid = norm === null;
  const advInvalid = adv === null;
  const invalidBranches = branches.filter(
    (branch) => parseReminderDays(bankInputs[branch.branch_id] ?? "") === null,
  );
  const bankInvalidAny = invalidBranches.length > 0;
  const formInvalid = normInvalid || advInvalid || bankInvalidAny;

  const dirty =
    (norm !== null && norm !== settings.employee_non_advance_days) ||
    (adv !== null && adv !== settings.employee_advance_days) ||
    branches.some((branch) => {
      const parsed = parseReminderDays(bankInputs[branch.branch_id] ?? "");
      return parsed !== null && parsed !== branch.days;
    });

  const normError = normInvalid ? REMINDER_DAYS_ERROR : serverErrors.nonAdvance;
  const advError = advInvalid ? REMINDER_DAYS_ERROR : serverErrors.advance;
  const bankError = activeBranch
    ? recv === null
      ? REMINDER_DAYS_ERROR
      : serverErrors.branches
    : serverErrors.branches;
  const bankSelectDescribedBy =
    [
      invalidBranches.length > 0 ? "reminder-bank-invalid-hint" : null,
      bankError ? "reminder-bank-error" : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  const saveHint = saving
    ? "正在保存…"
    : formInvalid
      ? "请先修正天数"
      : dirty
        ? "有未保存修改"
        : "当前设置已生效";

  const lastSavedText = settings.updated_at
    ? `最近保存：${settings.updated_by_name ?? "—"} · ${formatDateTime(settings.updated_at)}`
    : "最近保存：尚未保存 · 使用默认值";

  const clearServerError = React.useCallback((key: keyof ServerFieldErrors) => {
    setServerErrors((prev) => {
      if (!prev[key]) return prev;
      return { ...prev, [key]: undefined };
    });
  }, []);

  const handleNormChange = (raw: string) => {
    setNormInput(sanitizeDaysInput(raw));
    clearServerError("nonAdvance");
  };

  const handleAdvChange = (raw: string) => {
    setAdvInput(sanitizeDaysInput(raw));
    clearServerError("advance");
  };

  const handleNormStep = (delta: -1 | 1) => {
    setNormInput(clampStepDays(normInput, settings.employee_non_advance_days, delta));
    clearServerError("nonAdvance");
  };

  const handleAdvStep = (delta: -1 | 1) => {
    setAdvInput(clampStepDays(advInput, settings.employee_advance_days, delta));
    clearServerError("advance");
  };

  const handleBankChange = (raw: string) => {
    if (activeBranch === null) return;
    const next = sanitizeDaysInput(raw);
    setBankInputs((prev) => ({ ...prev, [activeBranch.branch_id]: next }));
    clearServerError("branches");
  };

  const handleBankStep = (delta: -1 | 1) => {
    if (activeBranch === null) return;
    const savedDays = activeBranch.days;
    setBankInputs((prev) => ({
      ...prev,
      [activeBranch.branch_id]: clampStepDays(
        prev[activeBranch.branch_id] ?? String(savedDays),
        savedDays,
        delta,
      ),
    }));
    clearServerError("branches");
  };

  const handleBankOrgChange = (value: string) => {
    const nextId = Number.parseInt(value, 10);
    if (!Number.isFinite(nextId)) return;
    if (!branches.some((branch) => branch.branch_id === nextId)) return;
    setBankOrgId(nextId);
    clearServerError("branches");
  };

  // 恢复默认：仅重置输入（60 / 90 与全部机构 90），不自动保存。
  const handleRestoreDefault = () => {
    setNormInput(String(REMINDER_DEFAULT_NON_ADVANCE_DAYS));
    setAdvInput(String(REMINDER_DEFAULT_ADVANCE_DAYS));
    const nextInputs: BankInputs = {};
    for (const branch of branches) {
      nextInputs[branch.branch_id] = String(REMINDER_DEFAULT_BRANCH_DAYS);
    }
    setBankInputs(nextInputs);
    setServerErrors({});
  };

  const handleSave = async () => {
    if (saving || formInvalid || norm === null || adv === null) return;
    const branchPayload: NonNullable<FinanceReminderSettingsUpdate["branches"]> = [];
    for (const branch of branches) {
      const days = parseReminderDays(bankInputs[branch.branch_id] ?? "");
      if (days === null) return;
      branchPayload.push({ branch_id: branch.branch_id, days });
    }
    setServerErrors({});
    const result = await onSave({
      employee_non_advance_days: norm,
      employee_advance_days: adv,
      branches: branchPayload,
    });
    if (!result.ok) {
      setServerErrors(mapServerFieldErrors(result.fieldErrors));
    }
  };

  return (
    <aside
      className={cn(FINANCE_CARD_CLASS, "flex min-w-0 flex-col px-5 pt-5 pb-[18px]")}
      aria-labelledby="reminder-rule-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="reminder-rule-title"
            className="m-0 flex items-center gap-2 text-[18px] leading-7 font-bold text-foreground"
          >
            <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
            提醒规则
          </h2>
          <p className="mt-1.5 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            修改天数后，未结订单的到期日按确认放款日重算。
          </p>
        </div>
        <FinancePill tone="grey">手动配置</FinancePill>
      </div>

      <div className="mt-3.5 rounded-[8px] border border-border bg-surface-raised px-3 py-2.5">
        <div className="flex items-center justify-between gap-2 text-[13px] leading-[18px]">
          <span className="text-muted-foreground">起算日</span>
          <b className="font-semibold text-foreground">确认放款日（D0）</b>
        </div>
        <p className="mt-[3px] mb-0 text-[12px] leading-[17px] text-muted-foreground">
          订单确认放款的放款日；按自然日计算，到账与付款不重置计时；未放款不进提醒。
        </p>
      </div>

      <div className={cn(RULE_BLOCK_CLASS, "mt-3.5")}>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <span className="flex items-center gap-2 text-[14px] leading-5 font-semibold text-foreground">
            <span
              aria-hidden="true"
              className="grid size-[26px] shrink-0 place-items-center rounded-[6px] bg-primary-soft text-primary-text [&_svg]:size-4"
            >
              <Users />
            </span>
            对员工应付
          </span>
          <FinancePill tone="grey">全局默认</FinancePill>
        </div>

        <DayStepperRow
          label="非垫付订单"
          note="财务订单未标记垫付"
          groupAriaLabel="调整非垫付订单应付提醒天数"
          minusAriaLabel="减少非垫付应付提醒天数"
          plusAriaLabel="增加非垫付应付提醒天数"
          inputAriaLabel="非垫付订单应付提醒天数"
          value={normInput}
          errorText={normError}
          errorId="reminder-norm-error"
          onValueChange={handleNormChange}
          onStep={handleNormStep}
          minusDisabled={isStepDisabled(normInput, -1)}
          plusDisabled={isStepDisabled(normInput, 1)}
          disabled={saving}
        />

        <DayStepperRow
          label="垫付订单"
          note="财务订单标记为垫付"
          groupAriaLabel="调整垫付订单应付提醒天数"
          minusAriaLabel="减少垫付应付提醒天数"
          plusAriaLabel="增加垫付应付提醒天数"
          inputAriaLabel="垫付订单应付提醒天数"
          value={advInput}
          errorText={advError}
          errorId="reminder-adv-error"
          onValueChange={handleAdvChange}
          onStep={handleAdvStep}
          minusDisabled={isStepDisabled(advInput, -1)}
          plusDisabled={isStepDisabled(advInput, 1)}
          disabled={saving}
        />

        <p className={RULE_COPY_CLASS}>
          非垫付：放款满{" "}
          <b className="font-semibold text-foreground">{norm !== null ? norm : "—"}</b>{" "}
          天·垫付：放款满{" "}
          <b className="font-semibold text-foreground">{adv !== null ? adv : "—"}</b>{" "}
          天，仍有未付余额即提醒。
        </p>
        <div className={RULE_EXAMPLE_CLASS}>
          示例（2026-09-18 放款）：非垫付{" "}
          <b className={RULE_EXAMPLE_DATE_CLASS}>{reminderExampleDate(norm)}</b> 到期 · 垫付{" "}
          <b className={RULE_EXAMPLE_DATE_CLASS}>{reminderExampleDate(adv)}</b> 到期
        </div>
      </div>

      <div className={RULE_BLOCK_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <span className="flex items-center gap-2 text-[14px] leading-5 font-semibold text-foreground">
            <span
              aria-hidden="true"
              className="grid size-[26px] shrink-0 place-items-center rounded-[6px] bg-pill-blue text-pill-blue-ink [&_svg]:size-4"
            >
              <Landmark />
            </span>
            对银行应收
          </span>
          <FinancePill tone="grey">按机构配置</FinancePill>
        </div>

        {activeBranch === null ? (
          <div className="rounded-[8px] border border-border bg-surface-raised px-3 py-2.5 text-[12px] leading-[18px] text-muted-foreground">
            暂无可配置的签单机构（尚无财务订单）；保存后仅生效员工应付两档天数。
          </div>
        ) : (
          <>
            <div className="rounded-[8px] border border-border bg-surface-raised px-3 py-2.5">
              <label
                htmlFor="reminder-bank-org"
                className="block text-[12px] leading-[18px] font-medium text-muted-foreground"
              >
                签单机构（底层管理主体）
              </label>
              <span className="relative mt-[5px] flex w-full">
                <select
                  id="reminder-bank-org"
                  aria-label="选择签单机构"
                  aria-invalid={invalidBranches.length > 0 || Boolean(bankError) ? true : undefined}
                  aria-describedby={bankSelectDescribedBy}
                  value={activeOrgId !== null ? String(activeOrgId) : ""}
                  onChange={(event) => handleBankOrgChange(event.target.value)}
                  disabled={saving || branches.length === 0}
                  className={cn(FINANCE_SELECT_CLASS, "h-[34px] w-full")}
                >
                  {branches.map((branch) => {
                    const invalid =
                      parseReminderDays(bankInputs[branch.branch_id] ?? "") === null;
                    return (
                      <option key={branch.branch_id} value={branch.branch_id}>
                        {branch.institution_name}
                        {invalid ? "（天数待修正）" : ""}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
              </span>
              {invalidBranches.length > 0 ? (
                <p
                  id="reminder-bank-invalid-hint"
                  role="status"
                  className="mt-1.5 mb-0 text-[12px] leading-[18px] font-medium text-danger-deep"
                >
                  待修正机构：{invalidBranches.map((branch) => branch.institution_name).join("、")}
                  （天数需为 1–180 的整数）
                </p>
              ) : null}
            </div>

            <DayStepperRow
              label={activeBranch.institution_name}
              note="全局默认 90 天，此机构可单独覆盖"
              groupAriaLabel="调整对银行应收提醒天数"
              minusAriaLabel="减少应收提醒天数"
              plusAriaLabel="增加应收提醒天数"
              inputAriaLabel="对银行应收提醒天数"
              value={activeRaw}
              errorText={bankError}
              errorId="reminder-bank-error"
              onValueChange={handleBankChange}
              onStep={handleBankStep}
              minusDisabled={isStepDisabled(activeRaw, -1)}
              plusDisabled={isStepDisabled(activeRaw, 1)}
              disabled={saving}
            />

            <p className={RULE_COPY_CLASS}>
              放款满{" "}
              <b className="font-semibold text-foreground">{recv !== null ? recv : "—"}</b>{" "}
              天，仍有未收余额即提醒。
            </p>
            <div className={RULE_EXAMPLE_CLASS}>
              示例：2026-09-18 放款 →{" "}
              <b className={RULE_EXAMPLE_DATE_CLASS}>{reminderExampleDate(recv)}</b> 到期
            </div>
          </>
        )}

        {activeBranch === null && bankError ? (
          <p
            id="reminder-bank-error"
            role="alert"
            className="m-0 text-[12px] leading-[18px] font-semibold text-danger-deep"
          >
            {bankError}
          </p>
        ) : null}
      </div>

      <div className="mt-0.5 flex items-start gap-2 rounded-[6px] bg-surface px-3 py-2.5 text-[12px] leading-[18px] text-muted-foreground">
        <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <span>
          保存后，全部未结订单按新天数重算到期日；已结清订单不变。未放款订单不进入提醒；员工付款按财务订单是否垫付取对应档位，机构回款按各自机构配置。
        </span>
      </div>

      <div className="mt-3.5 flex flex-col gap-2">
        <ActionButton
          type="button"
          variant="primary"
          size="lg"
          className="w-full"
          onClick={handleSave}
          disabled={saving || formInvalid}
          aria-busy={saving || undefined}
        >
          <Check aria-hidden="true" className="size-4" />
          保存设置
        </ActionButton>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] leading-[18px] text-muted-foreground">
          <span
            role="status"
            aria-live="polite"
            className={cn(
              dirty && !formInvalid && !saving
                ? "font-semibold text-pill-orange-ink"
                : "text-muted-foreground",
            )}
          >
            {saveHint}
          </span>
          <button
            type="button"
            onClick={handleRestoreDefault}
            disabled={saving}
            className="rounded-[4px] text-[12px] leading-[18px] font-semibold text-primary-text underline underline-offset-[3px] hover:text-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-50"
          >
            恢复默认 60 / 90 · 机构 90
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] leading-[18px] text-muted-foreground">
          <span>{lastSavedText}</span>
          <span>数据来源：财务订单与到期配置</span>
        </div>
      </div>
    </aside>
  );
}
