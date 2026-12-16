const AMOUNT_FORMATTER = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DATE_PARTS_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** 解析接口返回的 Decimal 字符串；非法值按 0 处理，避免 NaN 进入展示。 */
export function toAmountNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

/** 积分/金额展示：千分位 + 固定两位小数（1 元 = 1 积分）。 */
export function formatAmount(value: string | number | null | undefined): string {
  return AMOUNT_FORMATTER.format(toAmountNumber(value));
}

/** 费率/积分比例：去尾零，如 1.800 → 1.8、0.300 → 0.3。 */
export function formatRate(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return String(numeric);
}

/** MM-DD（用于行内紧凑日期与到期日）。 */
export function formatShortDate(value: string | null | undefined): string {
  if (!value) return "—";
  return value.length >= 10 ? value.slice(5, 10) : value;
}

/** 展示中文业务日期，如 2026-08-20 → 2026年8月20日；非法/为空返回 —。 */
export function formatDateCn(value: string | null | undefined): string {
  if (!value || value.length < 10) return "—";
  const [year, month, day] = value.slice(0, 10).split("-");
  if (!year || !month || !day) return value;
  return `${year}年${Number(month)}月${Number(day)}日`;
}

/** 东八区业务日 YYYY-MM-DD（与后端 today_shanghai 对齐）。 */
export function todayShanghai(date?: Date): string {
  const parts = DATE_PARTS_FORMATTER.formatToParts(date ?? new Date());
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/** 导出的文件名日期：YYYYMMDD（Asia/Shanghai）。 */
export function compactDateShanghai(date?: Date): string {
  return todayShanghai(date).replaceAll("-", "");
}

/** 接口 ISO 时间 → 上海时区 YYYY-MM-DD HH:mm；无效返回 —。 */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const parts = DATE_TIME_FORMATTER.formatToParts(parsed);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}`;
}

export type ParsedAmount = { ok: true; cents: number; normalized: string } | { ok: false };

/**
 * 解析用户输入的积分数值（最多两位小数、正数）。
 * 仅用于前端即时提示；最终以服务端校验为准。
 */
export function parsePositiveAmount(raw: string): ParsedAmount {
  const cleaned = raw.replace(/[,\s¥￥]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return { ok: false };
  const numeric = Number(cleaned);
  if (!Number.isFinite(numeric) || numeric <= 0) return { ok: false };
  return { ok: true, cents: Math.round(numeric * 100), normalized: cleaned };
}

/** 把服务端两位小数字符串按分比较（避免浮点误差）。 */
export function amountToCents(value: string | number | null | undefined): number {
  return Math.round(toAmountNumber(value) * 100);
}

/** 输入框仅保留数字与小数点，限制两位小数；用于金额输入。 */
export function sanitizeAmountInput(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, "");
  const [integerPart = "", ...rest] = cleaned.split(".");
  const integer = integerPart.replace(/^0+(?=\d)/, "").slice(0, 12);
  if (rest.length === 0) return integer;
  return `${integer || "0"}.${rest.join("").slice(0, 2)}`;
}

/** 文件名安全的客户/机构文本（仅用于前端构造下载 name 属性，实际文件名取响应头）。 */
export function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|\s]/g, "_");
}
