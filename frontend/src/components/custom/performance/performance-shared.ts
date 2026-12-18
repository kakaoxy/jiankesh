import type { PerformanceFilterOption } from "@/lib/api/performance";

export type PerformanceView = "points" | "workbench" | "history" | "batches" | "rules";

export const PERFORMANCE_VIEW_META: Record<
  PerformanceView,
  { title: string; lede: string }
> = {
  points: {
    title: "员工月度点数",
    lede: "先看每个人在每个签单月拿几个点，再看这个月有哪些待结算和已结算订单。点数是签单月的，结算按单发生；银行回款批可以跨月，但不同签单月不混用点数。",
  },
  workbench: {
    title: "订单结算",
    lede: "按员工筛选，跨签单月勾选已回款订单，按员工、签单月、点数分别汇总后一次结算。每一条都写明该员工在这笔订单上的签单月点数。",
  },
  history: {
    title: "已结算与调整",
    lede: "每笔已结算订单保留原结算和当时点数。订单取消可能让同签单月已结订单一起降档，差额作为回调挂在本人待扣，下一次结算自动抵扣。",
  },
  batches: {
    title: "银行回款批次",
    lede: "银行回款按批到账，一批可以同时包含多个签单月的订单。点开一批，能看到其中的订单分别属于哪个月、各自是什么点数。",
  },
  rules: {
    title: "规则与口径",
    lede: "销售点数按签单月累计签单金额定档；跟单、接待、管理按各自规则。所有数值可配置，已结算月份只产生回调、不改历史。",
  },
};

export const ROLE_CHIP_CLASS: Record<string, string> = {
  sales: "bg-primary-soft text-primary-text",
  follower: "bg-pill-blue text-pill-blue-ink",
  receptionist: "bg-pill-amber text-pill-amber-ink",
  manager: "bg-pill-plum text-pill-plum-ink",
};

export const ROLE_ORDER: Record<string, number> = {
  sales: 0,
  follower: 1,
  receptionist: 2,
  manager: 3,
};

const TONE_MAP = {
  grey: "grey",
  amber: "amber",
  red: "red",
  green: "green",
  blue: "blue",
} as const;

export type PerformancePillTone = (typeof TONE_MAP)[keyof typeof TONE_MAP];

export function pillTone(tone: string): PerformancePillTone {
  return TONE_MAP[tone as keyof typeof TONE_MAP] ?? "grey";
}

function splitMoney(raw: string | number | null | undefined): {
  negative: boolean;
  whole: string;
  frac: string;
} {
  const text = String(raw ?? "0").trim();
  const negative = text.startsWith("-") || text.startsWith("−");
  const unsigned = text.replace(/^[+\-−]/, "").replace(/,/g, "");
  const [wholeRaw = "0", fracRaw = ""] = unsigned.split(".");
  const whole = wholeRaw.replace(/^0+(?=\d)/, "") || "0";
  const frac = `${fracRaw}00`.slice(0, 2);
  return { negative, whole, frac };
}

function groupThousands(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 人民币元展示：固定 2 位、千分位；负数为 −¥，不带正号。 */
export function formatYuan(raw: string | number | null | undefined): string {
  const { negative, whole, frac } = splitMoney(raw);
  return `${negative ? "−" : ""}¥${groupThousands(whole)}.${frac}`;
}

/** 带符号金额：+¥1,234.00 / −¥1,234.00；0 为 ¥0.00。 */
export function formatSignedYuan(raw: string | number | null | undefined): string {
  const { negative, whole, frac } = splitMoney(raw);
  const zero = whole === "0" && frac === "00";
  if (zero) return "¥0.00";
  return `${negative ? "−" : "+"}¥${groupThousands(whole)}.${frac}`;
}

export function isZeroMoney(raw: string | number | null | undefined): boolean {
  const { whole, frac } = splitMoney(raw);
  return whole === "0" && frac === "00";
}

/** 人民币元→万元展示（2–6 位小数、千分位）。仅用于展示，不参与业务计算。 */
export function formatWan(raw: string | number | null | undefined, withUnit = true): string {
  const text = String(raw ?? "0").replace(/,/g, "");
  const value = Number(text) / 10000;
  if (!Number.isFinite(value)) return withUnit ? "— 万" : "—";
  const formatted = value.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
  return withUnit ? `${formatted} 万` : formatted;
}

/** 把输入框的十进制字符串移位（用于万元 ↔ 元精确换算，不走浮点）。 */
export function shiftDecimalText(raw: string, places: number): string | null {
  const clean = raw.trim().replace(/,/g, "");
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return null;
  const [wholeRaw = "0", fracRaw = ""] = clean.split(".");
  const digits = `${wholeRaw.replace(/^0+(?=\d)/, "") || "0"}${fracRaw}`;
  const point = wholeRaw.length + places;
  let result: string;
  if (point <= 0) result = `0.${"0".repeat(-point)}${digits}`;
  else if (point >= digits.length) result = `${digits}${"0".repeat(point - digits.length)}`;
  else result = `${digits.slice(0, point)}.${digits.slice(point)}`;
  return result.replace(/^0+(?=\d)/, "");
}

export function yuanInputToWan(raw: string): string {
  const shifted = shiftDecimalText(raw, -4);
  return (shifted ?? "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

export function wanInputToYuanRaw(raw: string): string {
  return shiftDecimalText(raw, 4) ?? "";
}

export function decimalPlaces(raw: string): number {
  const clean = raw.trim();
  const index = clean.indexOf(".");
  return index < 0 ? 0 : clean.length - index - 1;
}

export function isDecimalInput(raw: string): boolean {
  return /^\d+(?:\.\d+)?$/.test(raw.trim());
}

export function truncateText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function optionValueToId(value: string): number | null {
  if (value === "all") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `perf-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export const ALL_EMPLOYEE_LABEL = "全部人员";
export const ALL_MONTH_LABEL = "全部签单月";
export const ALL_BATCH_LABEL = "全部回款批";

export function employeeOptions(
  employees: { value: string; label: string }[],
): PerformanceFilterOption[] {
  return [{ value: "all", label: ALL_EMPLOYEE_LABEL }, ...employees];
}

export function monthOptions(months: PerformanceFilterOption[]): PerformanceFilterOption[] {
  return [{ value: "all", label: ALL_MONTH_LABEL }, ...months];
}

export function batchFilterOptions(
  batches: PerformanceFilterOption[],
): PerformanceFilterOption[] {
  return [{ value: "all", label: ALL_BATCH_LABEL }, ...batches];
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(date)
    .replace(/\//g, "-");
}
