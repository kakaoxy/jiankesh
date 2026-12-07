// 签单确认订单编号：格式 JK + 签单年月(YYYYMM) + 至少 3 位序号。
// 手改值由后端做原子占用校验，前端只做格式与年月提示。

const ORDER_NO_FORMAT = /^JK(\d{6})(\d{3,})$/;
export const ID_CARD_RE = /^\d{17}[\dXx]$/;
export const PHONE_RE = /^1\d{10}$/;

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
