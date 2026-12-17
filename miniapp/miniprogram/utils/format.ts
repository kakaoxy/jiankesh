/** 展示层格式化：日期按 Asia/Shanghai、金额 Decimal 字符串、脱敏（032 §4.5）。 */

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

/** 返回“上海时间”的 Date：用 getUTC* 读取即为上海墙上时间。 */
export function shanghaiNow(): Date {
  return new Date(Date.now() + 8 * 3600 * 1000);
}

export function dateToISO(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function todayISO(): string {
  return dateToISO(shanghaiNow());
}

export function greeting(): string {
  const hour = shanghaiNow().getUTCHours();
  if (hour < 12) {
    return "早上好";
  }
  if (hour < 18) {
    return "下午好";
  }
  return "晚上好";
}

export function weekdayLabel(iso: string | null | undefined): string {
  if (!iso) {
    return "";
  }
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) {
    return "";
  }
  const day = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  return `周${WEEKDAYS[day.getUTCDay()]}`;
}

/** `YYYY-MM-DD` → `MM-DD`（跨年场景传 withYear=true）。 */
export function formatDate(iso: string | null | undefined, withYear = false): string {
  if (!iso) {
    return "";
  }
  const value = iso.slice(0, 10);
  return withYear ? value : value.slice(5);
}

/** 日期时间 → `YYYY-MM-DD HH:mm`；兼容 `2026-12-12T10:00:00+08:00`。 */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value.slice(0, 16).replace("T", " ");
}

export function formatShortDateTime(value: string | null | undefined): string {
  const text = formatDateTime(value);
  return text ? text.slice(5) : "";
}

/** 今天 14:30 / 明天 10:00 / 12-12 14:30（跟单首页卡片）。 */
export function relativeDateTime(iso: string | null | undefined, time?: string | null): string {
  if (!iso) {
    return "还没约";
  }
  const day = iso.slice(0, 10);
  const today = todayISO();
  const tomorrow = dateToISO(new Date(shanghaiNow().getTime() + 24 * 3600 * 1000));
  const prefix = day === today ? "今天" : day === tomorrow ? "明天" : formatDate(day);
  return time ? `${prefix} ${time}` : prefix;
}

function stripTrailingZeros(value: string): string {
  if (value.indexOf(".") < 0) {
    return value;
  }
  return value.replace(/\.?0+$/, "");
}

function incrementDigits(digits: string): string {
  let index = digits.length - 1;
  while (index >= 0 && digits[index] === "9") {
    index -= 1;
  }
  if (index < 0) {
    return `1${"0".repeat(digits.length)}`;
  }
  return `${digits.slice(0, index)}${String(Number(digits[index]) + 1)}${"0".repeat(digits.length - index - 1)}`;
}

/**
 * 元 → 万元阅读数字（050）：最多两位、去尾零、四舍五入到 0.01 万。
 * 通过移动十进制小数点完成舍入，不经过浮点除法（小程序运行时不依赖 BigInt）。
 */
export function formatWan(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  let text = typeof value === "number" ? (Number.isFinite(value) ? value.toFixed(6) : "") : value.trim();
  if (!text) {
    return "—";
  }
  text = text.replace(/,/g, "");
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    return "—";
  }
  const combined = `${match[2]}${match[3] ?? ""}`;
  if (!/[1-9]/.test(combined)) {
    return "0";
  }
  const negative = match[1] === "-";
  // 0.01 万 = 100 元：把元的小数点左移两位后四舍五入到整数，即得到“0.01 万”的个数。
  const split = match[2].length - 2;
  let units = split > 0 ? combined.slice(0, split) : "0";
  let fraction = split > 0 ? combined.slice(split) : "0".repeat(-split) + combined;
  units = units.replace(/^0+(?=\d)/, "") || "0";
  if (Number((fraction + "00").slice(0, 2)) >= 50) {
    units = incrementDigits(units);
  }
  if (units === "0") {
    return negative ? ">-0.01" : "<0.01";
  }
  const padded = units.padStart(3, "0");
  const whole = (padded.slice(0, -2).replace(/^0+/, "") || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const cents = padded.slice(-2).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${cents ? `.${cents}` : ""}`;
}

export function formatWanWithUnit(value: string | number | null | undefined): string {
  const text = formatWan(value);
  return text === "—" ? text : `${text}万`;
}

/** 元展示：千分位整数，有分时保留两位；symbol=true 时加 ¥。 */
export function formatYuan(
  value: string | number | null | undefined,
  options: { symbol?: boolean; unit?: boolean } = {},
): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  const text = String(value).replace(/,/g, "");
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) {
    return "—";
  }
  const negative = numeric < 0;
  const abs = Math.abs(numeric);
  const fixed = abs.toFixed(2);
  const [integer, fraction] = fixed.split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const amount = fraction === "00" ? grouped : `${grouped}.${fraction}`;
  const sign = negative ? "-" : "";
  const prefix = options.symbol ? "¥" : "";
  const suffix = options.unit ? "元" : "";
  return `${sign}${prefix}${amount}${suffix}`;
}

/** 积分展示：沿用金额的数字格式，只换单位；固定政策值注明按单计。 */
export function formatPoints(
  value: string | number | null | undefined,
  options: { perOrder?: boolean } = {},
): string {
  const text = formatYuan(value);
  return text === "—" ? text : `${text} 积分${options.perOrder ? "/单" : ""}`;
}

/** 万元输入 → 元 Decimal 字符串（避免浮点直算；最多 6 位小数万 = 元精度到分）。 */
export function wanToYuan(input: string | null | undefined): string {
  if (input === null || input === undefined) {
    return "";
  }
  const value = input.trim();
  if (!value) {
    return "";
  }
  if (!/^\d+(\.\d{0,6})?$/.test(value)) {
    return "";
  }
  const [integer, fraction = ""] = value.split(".");
  const frac = (fraction + "000000").slice(0, 6);
  // 6 位小数万恰好是「分」：先拼成整数分，再还原为元（零分不带小数，保持既有返回值形态）。
  const centsDigits = `${integer}${frac}`.replace(/^0+(?=\d)/, "") || "0";
  const padded = centsDigits.padStart(3, "0");
  const yuan = padded.slice(0, -2).replace(/^0+(?=\d)/, "") || "0";
  const cents = padded.slice(-2);
  return cents === "00" ? yuan : `${yuan}.${cents}`;
}

/** 元 → 万元输入框值（最多 6 位小数，保证回填不丢分；显示层仍由 formatWan 截两位）。 */
export function yuanToWanInput(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "";
  }
  const text = String(value).trim().replace(/,/g, "");
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    const numeric = Number(text);
    if (!Number.isFinite(numeric)) {
      return "";
    }
    return stripTrailingZeros((numeric / 10000).toFixed(6));
  }
  const sign = match[1];
  const integer = match[2].replace(/^0+(?=\d)/, "") || "0";
  const centsFraction = ((match[3] ?? "") + "00").slice(0, 2);
  // 1 万 = 1,000,000 分：把「整数分」按 6 位小数重新插点，避免浮点舍入。
  const centsDigits = `${integer}${centsFraction}`.replace(/^0+(?=\d)/, "") || "0";
  const padded = centsDigits.padStart(7, "0");
  const wanInteger = padded.slice(0, -6).replace(/^0+(?=\d)/, "") || "0";
  const wanFraction = padded.slice(-6);
  return `${sign}${stripTrailingZeros(`${wanInteger}.${wanFraction}`)}`;
}

/** 两个元金额相加，返回元字符串（用于合计回显）。 */
export function addYuan(a: string | null | undefined, b: string | null | undefined): string {
  const left = Number(a || 0);
  const right = Number(b || 0);
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    return "";
  }
  return (left + right).toFixed(2);
}

/** 元金额差值（a-b），用于「和批的差 x 万」弱提示。 */
export function diffWan(a: string | null | undefined, b: string | null | undefined): string {
  const left = Number(a || 0);
  const right = Number(b || 0);
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    return "";
  }
  return formatWan(String(left - right));
}

/** 姓名展示：脱敏规则以后端下发为准，前端不做二次截断（032 §4.5）。 */
export function displayName(name: string | null | undefined): string {
  return name || "—";
}

/** 电话脱敏：138****2210（前 3 后 4），已脱敏原样返回。 */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) {
    return "";
  }
  if (phone.indexOf("*") >= 0) {
    return phone;
  }
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) {
    return phone;
  }
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}

/** 点数/费率展示：去掉尾零（2.0‰ → 2‰）。 */
export function formatRate(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  return stripTrailingZeros(String(value));
}

/** 文本省略辅助：WXML 用 CSS 实现，TS 侧仅兜底。 */
export function ellipsis(value: string | null | undefined, max: number): string {
  if (!value) {
    return "";
  }
  return value.length > max ? `${value.slice(0, max)}…` : value;
}
