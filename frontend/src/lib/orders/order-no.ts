// 签单确认订单编号：格式 JK + 签单年月(YYYYMM) + 至少 3 位序号。
// 手改值由后端做原子占用校验，前端只做格式与年月提示。

const ORDER_NO_FORMAT = /^JK(\d{6})(\d{3,})$/;
// 与 backend/app/schemas/order.py 的 _PHONE_RE / _ID_CARD_RE 保持一致：
// 手机号、固话、脱敏手机号；15/18 位身份证、脱敏身份证号。后端会先去除空格/连字符。
export const PHONE_RE = /^(?:1[3-9]\d{9}|0\d{2,3}\d{7,8}|1[3-9]\d\*{4}\d{4})$/;
export const ID_CARD_RE = /^(?:\d{15}|\d{17}[\dXx]|\d{3}\*{6,}\d{4})$/;

export function isValidPhone(value: string): boolean {
  return PHONE_RE.test(value.replace(/[\s-]/g, ""));
}

export function isValidIdCard(value: string): boolean {
  // 仅去首尾空白，与后端 _clean_id_card 的 strip() 对齐；中间空格/连字符两边都拒绝。
  // 不要 replace(/[\s-]/g, "")：后端不清理中间分隔符，放宽前端会制造新的不一致。
  return ID_CARD_RE.test(value.trim());
}

function matchOrderNo(value: string): string | null {
  const normalized = value.trim().toUpperCase();
  const match = ORDER_NO_FORMAT.exec(normalized);
  if (!match) return null;
  const month = Number(match[1].slice(4, 6));
  return month >= 1 && month <= 12 ? normalized : null;
}

export function isOrderNo(value: string): boolean {
  return matchOrderNo(value) !== null;
}

/** 从订单编号取年月（YYYYMM）；非法编号返回空串。 */
export function orderNoMonth(value: string): string {
  return matchOrderNo(value)?.slice(2, 8) ?? "";
}

/** 签单日期（YYYY-MM-DD）对应的编号年月；空日期返回空串。 */
export function yearMonthOf(signDate: string): string {
  return signDate ? signDate.slice(0, 7).replace("-", "") : "";
}
