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

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 预设范围换算成本地日期（含首尾整天，阶段 5 §3.4）。 */
export function rangeToDates(range: RangeKey, today: Date): { from: string; to: string } {
  const end = new Date(today);
  const start = new Date(today);
  if (range === "today") {
    return { from: toISODate(start), to: toISODate(end) };
  }
  const days = range === "30d" ? 29 : 6;
  start.setDate(start.getDate() - days);
  return { from: toISODate(start), to: toISODate(end) };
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
export function resolveRange(from: string, to: string, today: Date = new Date()): RangeKey {
  if (!from || !to) return "7d";
  for (const key of ["today", "7d", "30d"] as const) {
    const dates = rangeToDates(key, today);
    if (dates.from === from && dates.to === to) return key;
  }
  return "custom";
}
