import {
  formatCompanyRates,
  formatDay,
  formatPolicyValue,
  formatRate,
  tierRangeLabel,
} from "@/components/custom/banks/bank-utils";
import { policyModeLabels, type PolicyMode } from "@/lib/validation/bank";
import type { PolicyVersionResponse } from "@/lib/api/banks";

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function versionPeriod(version: PolicyVersionResponse): string {
  return version.effective_to
    ? `${formatDay(version.effective_from)} → ${formatDay(version.effective_to)}`
    : `${formatDay(version.effective_from)} 起`;
}

export function ratePreview(value: string): string {
  return value.trim() === "" ? "—" : `${Number(value).toFixed(1)}‰`;
}

export function versionSummary(version: PolicyVersionResponse): string {
  const hasTiers = Boolean(version.rate_tiers && version.rate_tiers.length > 0);
  const rates = hasTiers
    ? `分 ${version.rate_tiers?.length ?? 0} 档（${tierRangeLabel(version.rate_tiers)}）`
    : `员工 对公 ${formatRate(version.pub_rate)} / 对私 ${formatRate(version.pri_rate)}`;
  const company = hasTiers
    ? null
    : `公司 ${formatCompanyRates(version.company_pub_rate, version.company_pri_rate, version.company_sub_rate)}`;
  const policies = [
    version.stage_mode ? `阶段 ${formatPolicyValue(version.stage_mode, version.stage_value)}` : null,
    version.special_mode
      ? `特别 ${formatPolicyValue(version.special_mode, version.special_value)}`
      : null,
  ].filter(Boolean);
  return [rates, company, ...policies].filter(Boolean).join(" · ");
}

export const MODE_OPTIONS: { value: PolicyMode; label: string }[] = [
  { value: "none", label: policyModeLabels.none },
  { value: "amount", label: "按金额" },
  { value: "ratio", label: "按比例" },
];
