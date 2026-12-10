export function toWan(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  return Number(value) / 10000;
}

/** 万元 → 元，保留到分；禁止整数四舍五入丢分（审查 G-05）。 */
export function toYuan(value: number): string {
  return (Math.round(value * 1_000_000) / 100).toFixed(2);
}

/** 金额输入转元：字段适用且非空才提交；非法或负数返回 null，空串返回 null，"0" 显式保留为 0.00。 */
export function optionalYuan(value: string, applicable: boolean): string | null {
  if (!applicable || value.trim() === "") return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return toYuan(amount);
}
