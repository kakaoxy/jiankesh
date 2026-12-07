import type { AuditFilterValues } from "@/lib/audit-filters";

/**
 * 筛选条件 ↔ URL 查询串（阶段 5 §3.4）：空值不写入，`page`/`page_size` 为默认值时省略，
 * 保证刷新、后退与复制链接都能还原同一组条件。
 */
export function buildAuditQuery(
  filters: AuditFilterValues,
  page: number,
  pageSize: number,
  defaults: { pageSize?: number } = {},
): string {
  const params = new URLSearchParams();
  for (const key of ["from", "to", "operator", "module", "action", "object"] as const) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  if (page > 1) params.set("page", String(page));
  if (pageSize !== (defaults.pageSize ?? 9)) params.set("page_size", String(pageSize));
  return params.toString();
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 校验真实日历日期（拒绝 2026-13-40 这类形状合法但日期非法的值）。 */
export function isValidISODate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** 日志表默认每页 9 条；URL 只接受 1–100 的 page_size（阶段 5 §3.4）。 */
export const AUDIT_PAGE_SIZE = 9;
const MAX_PAGE_SIZE = 100;

function first(params: Record<string, string | string[] | undefined>, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

/** 解析 URL 参数；日期非法时留空由页面填默认范围，超长文本截断。 */
export function parseAuditFilters(params: Record<string, string | string[] | undefined>): {
  filters: AuditFilterValues;
  page: number;
  pageSize: number;
} {
  const rawPage = Number.parseInt(first(params, "page"), 10);
  const rawPageSize = Number.parseInt(first(params, "page_size"), 10);
  const rawFrom = first(params, "from");
  const rawTo = first(params, "to");
  return {
    filters: {
      from: isValidISODate(rawFrom) ? rawFrom : "",
      to: isValidISODate(rawTo) ? rawTo : "",
      operator: first(params, "operator").slice(0, 64),
      module: first(params, "module").slice(0, 32),
      action: first(params, "action").slice(0, 64),
      object: first(params, "object").slice(0, 64),
    },
    page: Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1,
    pageSize:
      Number.isFinite(rawPageSize) && rawPageSize > 0 && rawPageSize <= MAX_PAGE_SIZE
        ? rawPageSize
        : AUDIT_PAGE_SIZE,
  };
}
