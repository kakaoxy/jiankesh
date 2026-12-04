export type AuditFilterValues = {
  from: string;
  to: string;
  operator: string;
  module: string;
  action: string;
  object: string;
};

export const EMPTY_AUDIT_FILTERS: AuditFilterValues = {
  from: "",
  to: "",
  operator: "",
  module: "",
  action: "",
  object: "",
};

export const AUDIT_RANGE_OPTIONS = [
  { value: "7d", label: "近 7 天" },
  { value: "today", label: "今天" },
  { value: "30d", label: "近 30 天" },
  { value: "custom", label: "自定义范围" },
] as const;

export type RangeKey = (typeof AUDIT_RANGE_OPTIONS)[number]["value"];

/** 日志日期口径固定为 Asia/Shanghai（阶段 5 §3.4），不受服务器或浏览器时区影响。 */
export const AUDIT_TIME_ZONE = "Asia/Shanghai";

/** 以 Asia/Shanghai 返回今天的 `YYYY-MM-DD`。 */
export function shanghaiDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: AUDIT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** ISO 日期加减天数；按 UTC 解析，避免宿主时区参与运算。 */
export function addDaysISO(date: string, days: number): string {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed)) return date;
  return new Date(parsed + days * 86_400_000).toISOString().slice(0, 10);
}

/** 预设范围换算成 ISO 日期（含首尾整天，阶段 5 §3.4）。 */
export function rangeToDates(range: RangeKey, todayISO: string): { from: string; to: string } {
  if (range === "today") return { from: todayISO, to: todayISO };
  return { from: addDaysISO(todayISO, range === "30d" ? -29 : -6), to: todayISO };
}

/** 闭区间天数；格式非法返回 null。 */
export function diffInDays(from: string, to: string): number | null {
  if (!from || !to) return null;
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.round((end - start) / 86_400_000) + 1;
}

/**
 * 由 URL 反推时间范围：与今天/近 7 天/近 30 天完全一致才认为是对应预设，
 * 否则按自定义范围处理（刷新后下拉仍显示「自定义范围」）。
 */
export function resolveRange(
  from: string,
  to: string,
  todayISO: string = shanghaiDate(),
): RangeKey {
  if (!from || !to) return "7d";
  for (const key of ["today", "7d", "30d"] as const) {
    const dates = rangeToDates(key, todayISO);
    if (dates.from === from && dates.to === to) return key;
  }
  return "custom";
}
