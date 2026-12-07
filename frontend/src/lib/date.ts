/** 业务日统一按 Asia/Shanghai（见 AGENTS.md §8），避免浏览器时区把边界日期算偏一天。 */
export const BUSINESS_TIME_ZONE = "Asia/Shanghai";

/** 以 Asia/Shanghai 返回 `YYYY-MM-DD`；测试可注入固定时间。 */
export function shanghaiDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** 当前业务日（上海时区）。 */
export function todayISO(): string {
  return shanghaiDate();
}
