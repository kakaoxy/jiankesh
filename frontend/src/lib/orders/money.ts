export function toWan(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  return Number(value) / 10000;
}

/** 万元 → 元，保留到分；禁止整数四舍五入丢分（审查 G-05）。 */
export function toYuan(value: number): string {
  return (Math.round(value * 1_000_000) / 100).toFixed(2);
}
