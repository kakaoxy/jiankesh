/**
 * 工作台展示层纯函数：金额精确合计、比例、月份与日期标签。
 * 仅用于展示，不改变后端口径；金额合计用 BigInt 分，禁止浮点累加。
 */

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);
const HUNDRED = BigInt(100);
const THOUSAND = BigInt(1000);
const TEN_THOUSAND = BigInt(10000);

/** 解析十进制金额字符串（最多两位小数）为分；非法返回 null。 */
export function parseAmountCents(value: string | number | null | undefined): bigint | null {
  if (value === null || value === undefined) return null;
  const text =
    typeof value === "number"
      ? Number.isFinite(value)
        ? value.toFixed(2)
        : ""
      : value.trim();
  if (!text) return null;
  const match = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(text.replace(/,/g, ""));
  if (!match) return null;
  const fraction = (match[3] ?? "").padEnd(2, "0");
  const cents = BigInt(match[2]) * HUNDRED + BigInt(fraction || "0");
  return match[1] === "-" ? -cents : cents;
}

export function amountToCentsBigInt(value: string | number | null | undefined): bigint {
  return parseAmountCents(value) ?? ZERO;
}

export function centsToAmountString(cents: bigint): string {
  const negative = cents < ZERO;
  const abs = negative ? -cents : cents;
  const whole = abs / HUNDRED;
  const fraction = (abs % HUNDRED).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

/** 多个两位小数字符串精确相加，结果保持两位小数。 */
export function sumAmountStrings(values: readonly string[]): string {
  const total = values.reduce<bigint>((sum, value) => sum + amountToCentsBigInt(value), ZERO);
  return centsToAmountString(total);
}

export type PayableSubsetAmounts = {
  total: string;
  paid: string;
  outstanding: string;
  advance_subsidy: string;
};

/** 应付表当前筛选子集的四列合计（分累加，无浮点误差）。 */
export function sumPayableSubset(rows: readonly PayableSubsetAmounts[]): {
  total: string;
  paid: string;
  outstanding: string;
  advanceSubsidy: string;
} {
  let total = ZERO;
  let paid = ZERO;
  let outstanding = ZERO;
  let advanceSubsidy = ZERO;
  for (const row of rows) {
    total += amountToCentsBigInt(row.total);
    paid += amountToCentsBigInt(row.paid);
    outstanding += amountToCentsBigInt(row.outstanding);
    advanceSubsidy += amountToCentsBigInt(row.advance_subsidy);
  }
  return {
    total: centsToAmountString(total),
    paid: centsToAmountString(paid),
    outstanding: centsToAmountString(outstanding),
    advanceSubsidy: centsToAmountString(advanceSubsidy),
  };
}

export function isZeroAmount(value: string | number | null | undefined): boolean {
  return amountToCentsBigInt(value) === ZERO;
}

/** part / total × 100，四舍五入保留 digits 位小数（非负，返回不含 % 的文本）。 */
export function ratioPercentText(part: string, total: string, digits = 1): string {
  const p = amountToCentsBigInt(part);
  const t = amountToCentsBigInt(total);
  const scale = TEN ** BigInt(digits);
  if (t <= ZERO || p <= ZERO) return (0).toFixed(digits);
  const numerator = p * HUNDRED * scale;
  let quotient = numerator / t;
  if ((numerator % t) * TWO >= t) quotient += ONE;
  const whole = quotient / scale;
  if (digits <= 0) return whole.toString();
  const fraction = (quotient % scale).toString().padStart(digits, "0");
  return `${whole}.${fraction}`;
}

/** 展示层百分比数值（0–100，用于进度条 value）。 */
export function percentOf(part: string, total: string): number {
  const t = amountToCentsBigInt(total);
  if (t <= ZERO) return 0;
  const p = amountToCentsBigInt(part);
  if (p <= ZERO) return 0;
  const scaled = Number((p * TEN_THOUSAND) / t) / 100;
  return Math.max(0, Math.min(100, scaled));
}

export function maxAmountString(values: readonly string[]): string {
  let max = ZERO;
  for (const value of values) {
    const cents = amountToCentsBigInt(value);
    if (cents > max) max = cents;
  }
  return centsToAmountString(max);
}

/** 柱高：相对最高值按比例缩放（仅展示，最高值 = maxHeight），非零金额至少 2px。 */
export function relativeBarHeight(part: string, max: string, maxHeight: number): number {
  const p = amountToCentsBigInt(part);
  const m = amountToCentsBigInt(max);
  if (p <= ZERO || m <= ZERO) return 0;
  const ratio = Number((p * THOUSAND) / m) / 1000;
  return Math.max(2, Math.round(ratio * maxHeight));
}

/** 2026-12 → 2026年12月。 */
export function formatMonthCn(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  return match ? `${match[1]}年${Number(match[2])}月` : month;
}

/** 2026-12 → 12月。 */
export function monthNumberLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  return match ? `${Number(match[2])}月` : month;
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** 由后端返回的 YYYY-MM-DD 取星期标签（仅展示）。 */
export function weekdayLabel(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return "";
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(parsed.getTime())) return "";
  return WEEKDAYS[parsed.getUTCDay()] ?? "";
}

/** 柱顶积分缩略：去尾零（42,000.00 → 42,000；42,000.50 → 42,000.5），数值不变。 */
export function formatAmountCompact(value: string | null | undefined): string {
  const cents = parseAmountCents(value);
  if (cents === null) return "—";
  const negative = cents < ZERO;
  const abs = negative ? -cents : cents;
  const whole = (abs / HUNDRED).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (abs % HUNDRED).toString().padStart(2, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}
