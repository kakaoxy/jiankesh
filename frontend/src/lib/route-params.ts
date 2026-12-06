/** Next.js App Router searchParams 的统一读取工具。 */
export type RouteSearchParams = Record<string, string | string[] | undefined>;

/** 同名参数只取第一个；缺省返回空字符串，调用方不用重复判空。 */
export function firstParam(params: RouteSearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

/** 路由/查询参数里的正整数 id；非法值返回 null。 */
export function parsePositiveId(raw: string): number | null {
  if (!raw) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}
