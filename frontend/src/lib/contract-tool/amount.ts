/** 合同工具金额：清洗、千分位、校验、规范人民币大写（D3 确认 F2/F3/F4 规则；D5 输入单位为万元）。 */

/** 清洗金额输入（万元）：只留数字与小数点，只留第一个小数点，5 位整数 + 6 位小数，去前导零。 */
export function cleanAmount(raw: string | null | undefined): string {
  let s = String(raw == null ? "" : raw).replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "");
  let intPart = s.split(".")[0] || "";
  const decPart = s.includes(".") ? s.slice(s.indexOf(".") + 1).slice(0, 6) : null;
  intPart = intPart.replace(/^0+(?=\d)/, "").slice(0, 5);
  if (intPart === "" && s.startsWith(".")) intPart = "0";
  if (intPart === "" && !s.includes(".")) return "";
  return intPart + (decPart !== null ? "." + decPart : "");
}

/** 千分位展示（输入框）。条款正文另用 String(Number(raw)) 的规范数字。 */
export function fmtAmount(raw: string | null | undefined): string {
  if (!raw) return "";
  const parts = String(raw).split(".");
  const intPart = (parts[0] || "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return parts.length > 1 ? intPart + "." + parts[1] : intPart;
}

/** 金额统一校验文案（万元输入）；空、格式、0、超上限。返回空串表示通过。 */
export function amountError(raw: string | null | undefined): string {
  const s = String(raw == null ? "" : raw).trim();
  if (s === "") return "请填写金额";
  if (!/^\d+(\.\d{1,6})?$/.test(s)) return "请输入有效金额，最多 6 位小数";
  if (!/[1-9]/.test(s.replace(".", ""))) return "金额必须大于 0";
  if (s.split(".")[0].length > 5) return "金额不能超过 99,999.999999 万元";
  return "";
}

/**
 * 万元 → 元：按字符串十进制精确换算（不用浮点），结果去尾零。
 * 1 万元 = 10000 元，1 元 = 0.0001 万元，1 分 = 0.000001 万元。
 * 只用于大写 / 条款正文；输入应已通过 cleanAmount。
 */
export function wanToYuan(rawWan: string | null | undefined): string {
  const s = String(rawWan == null ? "" : rawWan).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return "0";
  const [intRaw, fracRaw = ""] = s.split(".");
  const intPart = intRaw.replace(/^0+(?=\d)/, "") || "0";
  const frac6 = (fracRaw + "000000").slice(0, 6);
  // 6 位小数万元 = 分：整数部分 × 1,000,000 + 6 位小数 → 以「分」为单位的整数。
  const cents = BigInt(intPart) * BigInt(1000000) + BigInt(frac6);
  const yuan = cents / BigInt(100);
  const rem = cents % BigInt(100);
  if (rem === BigInt(0)) return yuan.toString();
  return yuan.toString() + "." + rem.toString().padStart(2, "0").replace(/0+$/, "");
}

function fourToUpper(group: string): string {
  const digits = "零壹贰叁肆伍陆柒捌玖";
  const units = ["", "拾", "佰", "仟"];
  let out = "";
  let zero = false;
  for (let i = 0; i < group.length; i++) {
    const d = Number(group[i]);
    const pos = group.length - 1 - i;
    if (d === 0) {
      if (out !== "") zero = true;
    } else {
      if (zero) {
        out += "零";
        zero = false;
      }
      out += digits[d] + units[pos];
    }
  }
  return out;
}

/** 规范人民币大写：零的合并正确，大小写来自同一字符串。空串返回空串。 */
export function upperAmount(raw: string | null | undefined): string {
  if (!raw) return "";
  const parts = String(raw).split(".");
  const digits = "零壹贰叁肆伍陆柒捌玖";
  const intPart = (parts[0] || "0").replace(/^0+(?=\d)/, "") || "0";
  const dec = (parts[1] || "").padEnd(2, "0").slice(0, 2);
  const jiao = Number(dec[0]);
  const fen = Number(dec[1]);
  let res = "";
  if (intPart !== "0") {
    const groups: string[] = [];
    for (let i = intPart.length; i > 0; i -= 4) groups.unshift(intPart.slice(Math.max(0, i - 4), i));
    const bigUnits = ["", "万", "亿"];
    let out = "";
    let pendingZero = false;
    let prevEndedZero = false;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const val = Number(g);
      const bigUnit = bigUnits[groups.length - 1 - gi];
      if (val === 0) {
        if (out !== "") pendingZero = true;
        prevEndedZero = false;
        continue;
      }
      if (out !== "" && (pendingZero || g[0] === "0" || prevEndedZero)) out += "零";
      out += fourToUpper(g) + bigUnit;
      pendingZero = false;
      prevEndedZero = g[g.length - 1] === "0";
    }
    res = out + "元";
  }
  if (jiao === 0 && fen === 0) return res === "" ? "零元整" : res + "整";
  if (intPart === "0") {
    if (jiao > 0) return digits[jiao] + "角" + (fen > 0 ? digits[fen] + "分" : "");
    return digits[fen] + "分";
  }
  if (jiao === 0) return res + "零" + digits[fen] + "分";
  if (fen === 0) return res + digits[jiao] + "角";
  return res + digits[jiao] + "角" + digits[fen] + "分";
}
