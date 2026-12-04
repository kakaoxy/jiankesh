const TIME_ZONE = "Asia/Shanghai";

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

type DateTimeParts = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
};

function toParts(date: Date): DateTimeParts {
  const parts = dateTimeFormatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour") === "24" ? "00" : pick("hour"),
    minute: pick("minute"),
  };
}

function dateKey(parts: DateTimeParts): string {
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * 操作日志时间：同年显示 `MM-DD HH:mm`，跨年补全年份（阶段 5 §3.5）。
 * 统一按 Asia/Shanghai 渲染，避免服务端与浏览器时区不一致。
 */
export function formatAuditTime(value: string, now: Date = new Date()): string {
  const target = new Date(value);
  if (Number.isNaN(target.getTime())) return "—";
  const targetParts = toParts(target);
  const nowParts = toParts(now);
  const clock = `${targetParts.hour}:${targetParts.minute}`;
  if (targetParts.year === nowParts.year) {
    return `${targetParts.month}-${targetParts.day} ${clock}`;
  }
  return `${targetParts.year}-${targetParts.month}-${targetParts.day} ${clock}`;
}

/** 业务时间：`YYYY-MM-DD HH:mm`（Asia/Shanghai）。 */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const target = new Date(value);
  if (Number.isNaN(target.getTime())) return "—";
  const parts = toParts(target);
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** 日志详情里的完整时间：`YYYY-MM-DD HH:mm:ss`（阶段 5 §3.7）。 */
export function formatAuditDateTime(value: string): string {
  const target = new Date(value);
  if (Number.isNaN(target.getTime())) return "—";
  const parts = toParts(target);
  const seconds = new Intl.DateTimeFormat("zh-CN", {
    timeZone: TIME_ZONE,
    second: "2-digit",
    hour12: false,
  })
    .formatToParts(target)
    .find((part) => part.type === "second")?.value;
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${seconds ?? "00"}`;
}

/**
 * 最近登录时间按 Asia/Shanghai 渲染，避免浏览器时区漂移（阶段 3 §3.8）。
 */
export function formatLastLogin(value: string | null | undefined, now: Date = new Date()): string {
  if (!value) return "未登录";
  const target = new Date(value);
  if (Number.isNaN(target.getTime())) return "未登录";

  const targetParts = toParts(target);
  const todayParts = toParts(now);
  const yesterdayParts = toParts(new Date(now.getTime() - 24 * 60 * 60 * 1000));

  if (dateKey(targetParts) === dateKey(todayParts)) {
    return `今日 ${targetParts.hour}:${targetParts.minute}`;
  }
  if (dateKey(targetParts) === dateKey(yesterdayParts)) {
    return `昨日 ${targetParts.hour}:${targetParts.minute}`;
  }
  if (targetParts.year === todayParts.year) {
    return `${targetParts.month}-${targetParts.day} ${targetParts.hour}:${targetParts.minute}`;
  }
  return `${targetParts.year}-${targetParts.month}-${targetParts.day}`;
}
