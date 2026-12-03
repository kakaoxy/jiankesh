import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";

import { AuditClient } from "./audit-client";
import { diffInDays, rangeToDates, resolveRange, toISODate } from "@/lib/audit-filters";
import { buildAuditQuery, parseAuditFilters } from "@/lib/audit-query";
import type { AuditLogList, AuditOptions, AuditStats } from "@/lib/api/audit";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";
import { MOCK_AUDIT_LIST, MOCK_AUDIT_OPTIONS, MOCK_AUDIT_STATS } from "@/mocks/audit";

// 父级布局按会话鉴权阻塞渲染，本页随之为阻塞式路由。
export const instant = false;

export const metadata: Metadata = {
  title: "操作日志 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  // 默认时间范围依赖「今天」，属于动态数据；先声明 I/O 边界，避免预渲染时读到会变化的日期。
  await io();
  const demo = first(params, "demo") === "1" && process.env.NODE_ENV !== "production";

  const parsed = parseAuditFilters(params);
  const range = resolveRange(parsed.filters.from, parsed.filters.to);
  const defaults = rangeToDates(range === "custom" ? "7d" : range, new Date());
  const from = parsed.filters.from || defaults.from;
  const to = parsed.filters.to || defaults.to;

  // 超过 180 天或倒置的区间按「最近 180 天」收窄，避免把非法范围透传给后端（§3.4）。
  const span = diffInDays(from, to);
  const safeRange =
    span !== null && (span > 180 || span < 0)
      ? (() => {
          const today = new Date();
          const start = new Date(today);
          start.setDate(start.getDate() - 179);
          return { from: toISODate(start), to: toISODate(today) };
        })()
      : { from, to };

  const filters = { ...parsed.filters, from: safeRange.from, to: safeRange.to };
  const page = parsed.page;
  const pageSize = 9;

  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=%2Fsystem%2Faudit");

  const permissions = new Set(session.user.permissions);
  const query = buildAuditQuery(filters, page, pageSize);

  // 列表、统计、字典互不依赖，并行取数（FE-01）。
  const [logsResult, statsResult, optionsResult] = demo
    ? [
        { ok: true as const, data: { ...MOCK_AUDIT_LIST, page } },
        { ok: true as const, data: MOCK_AUDIT_STATS },
        { ok: true as const, data: MOCK_AUDIT_OPTIONS },
      ]
    : await Promise.all([
        serverGet<AuditLogList>(`/audit-logs${query ? `?${query}` : ""}`),
        serverGet<AuditStats>("/audit-logs/stats?range=today"),
        serverGet<AuditOptions>("/audit-logs/options"),
      ]);

  return (
    <AuditClient
      logs={logsResult.ok ? logsResult.data : null}
      stats={statsResult.ok ? statsResult.data : null}
      options={optionsResult.ok ? optionsResult.data : null}
      filters={filters}
      range={range}
      page={page}
      pageSize={pageSize}
      canExport={permissions.has("system.audit.export")}
      demo={demo}
    />
  );
}
