/**
 * 贷款类金额阅读格式（050）：万元、最多两位小数、去尾零、四舍五入到 0.01 万。
 * 只做展示；业务入参、校验、比较和精度始终使用元值，禁止把返回文本回填表单。
 */
type DecimalText = string | number | null | undefined;

type FormatOptions = {
  /** 默认带「万」；表格单元格的表头已写明万元时可关闭。 */
  unit?: boolean;
};

function parseDecimal(value: DecimalText): { negative: boolean; integer: string; fraction: string; nonzero: boolean } | null {
  if (value === null || value === undefined) return null;
  let text = typeof value === "number" ? (Number.isFinite(value) ? value.toFixed(6) : "") : value.trim();
  if (!text) return null;
  text = text.replace(/,/g, "");
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const fraction = match[3] ?? "";
  const nonzero = /[1-9]/.test(`${match[2]}${fraction}`);
  return { negative: nonzero && match[1] === "-", integer: match[2], fraction, nonzero };
}

function incrementDigits(digits: string): string {
  let index = digits.length - 1;
  while (index >= 0 && digits[index] === "9") index -= 1;
  if (index < 0) return `1${"0".repeat(digits.length)}`;
  return `${digits.slice(0, index)}${String(Number(digits[index]) + 1)}${"0".repeat(digits.length - index - 1)}`;
}

/**
 * 四舍五入到整数个 0.01 万。元值左移两位（÷100），已是万元的值右移两位（×100）；
 * 通过移动十进制小数点完成，避免二进制浮点落在舍入边界另一侧。
 */
function roundHundredthWan(value: DecimalText, source: "yuan" | "wan"): { negative: boolean; units: string; nonzero: boolean } | null {
  const parsed = parseDecimal(value);
  if (!parsed) return null;
  if (!parsed.nonzero) return { negative: false, units: "0", nonzero: false };
  const combined = `${parsed.integer}${parsed.fraction}`;
  const point = parsed.integer.length + (source === "yuan" ? -2 : 2);
  let integerPart = "0";
  let fraction = "";
  if (point <= 0) {
    fraction = `${"0".repeat(-point)}${combined}`;
  } else {
    const padded = point > combined.length ? `${combined}${"0".repeat(point - combined.length)}` : combined;
    integerPart = padded.slice(0, point).replace(/^0+(?=\d)/, "") || "0";
    fraction = point < combined.length ? combined.slice(point) : "";
  }
  if ((fraction[0] ?? "0") >= "5") integerPart = incrementDigits(integerPart);
  return { negative: parsed.negative, units: integerPart, nonzero: true };
}

function renderWan(value: DecimalText, source: "yuan" | "wan", options: FormatOptions): string {
  const rounded = roundHundredthWan(value, source);
  if (!rounded) return "—";
  const suffix = options.unit === false ? "" : "万";
  if (rounded.units === "0") {
    if (rounded.nonzero) return rounded.negative ? `>-0.01${suffix}` : `<0.01${suffix}`;
    return `0${suffix}`;
  }
  const digits = rounded.units.padStart(3, "0");
  const whole = digits.slice(0, -2).replace(/^0+(?=\d)/, "");
  const fraction = digits.slice(-2).replace(/0+$/, "");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${rounded.negative ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}${suffix}`;
}

/** 原始接口/财务字段（元）→ 万元阅读文本。 */
export function formatWanFromYuan(value: DecimalText, options: FormatOptions = {}): string {
  return renderWan(value, "yuan", options);
}

/** 已由订单视图转换为万元的值 → 统一万元文本（用于现有订单展示模型）。 */
export function formatWanFromWan(value: DecimalText, options: FormatOptions = {}): string {
  return renderWan(value, "wan", options);
}
