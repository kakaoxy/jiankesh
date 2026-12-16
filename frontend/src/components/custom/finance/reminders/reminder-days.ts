/**
 * 到期提醒规则的天数解析与示例日期计算（纯前端、无时区漂移）。
 * 与设计稿 Reminders.dc.html 的 validDays / addDays / clampStep 行为一致；
 * 最终校验与到期日重算仍以后端 PUT /finance/reminders/settings 为准。
 */

export const REMINDER_DAYS_ERROR = "请输入 1–180 的整数天数";

export const REMINDER_DEFAULT_NON_ADVANCE_DAYS = 60;
export const REMINDER_DEFAULT_ADVANCE_DAYS = 90;
export const REMINDER_DEFAULT_BRANCH_DAYS = 90;

/** 示例放款日（与设计稿一致）：到期日 = 该日 + 天数。 */
export const REMINDER_SAMPLE_DISBURSEMENT_DATE = "2026-09-18";

/** 输入仅保留数字、最多 3 位（0/181 保留下来交给校验提示，不静默纠正）。 */
export function sanitizeDaysInput(raw: string): string {
  return raw.replace(/[^0-9]/g, "").slice(0, 3);
}

/** 1–180 的整数天数；非法返回 null。 */
export function parseReminderDays(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d+$/.test(value)) return null;
  const days = Number.parseInt(value, 10);
  return days >= 1 && days <= 180 ? days : null;
}

/** 纯日期加天数：使用 UTC 计算，避免浏览器时区导致日期漂移。 */
export function addDaysUtc(dateStr: string, days: number): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 规则示例到期日：非法输入时给出口径文案。 */
export function reminderExampleDate(days: number | null): string {
  return days === null ? "请输入有效天数" : addDaysUtc(REMINDER_SAMPLE_DISBURSEMENT_DATE, days);
}

/**
 * −/+ 步进：基于当前输入；当前输入非法时回退到已保存值，再 +/-1 并夹在 1–180。
 */
export function clampStepDays(
  currentInput: string,
  savedDays: number,
  delta: -1 | 1,
): string {
  const parsed = parseReminderDays(currentInput);
  const base = parsed === null ? savedDays : parsed;
  return String(Math.min(180, Math.max(1, base + delta)));
}

/** 步进按钮禁用：非法输入时不禁用（点一下可回到已保存值附近）；1 不可减、180 不可加。 */
export function isStepDisabled(currentInput: string, delta: -1 | 1): boolean {
  const parsed = parseReminderDays(currentInput);
  if (parsed === null) return false;
  return delta < 0 ? parsed <= 1 : parsed >= 180;
}
