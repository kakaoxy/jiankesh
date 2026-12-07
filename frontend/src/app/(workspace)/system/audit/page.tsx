import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";

import { AuditClient } from "./audit-client";
import { addDaysISO, diffInDays, rangeToDates, resolveRange, shanghaiDate } from "@/lib/audit-filters";
import { buildAuditQuery, parseAuditFilters } from "@/lib/audit-query";
import type { AuditLogList, AuditOptions, AuditStats } from "@/lib/api/audit";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";

// 父级布局按会话鉴权阻塞渲染，本页随之为阻塞式路由。
export const instant = false;

export const metadata: Metadata = {
  title: "操作日志 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  // 默认时间范围依赖「今天」，属于动态数据；先声明 I/O 边界，避免预渲染时读到会变化的日期。
  await io();

  const parsed = parseAuditFilters(params);
  const todayISO = shanghaiDate();
  const range = resolveRange(parsed.filters.from, parsed.filters.to, todayISO);
  const defaults = rangeToDates(range === "custom" ? "7d" : range, todayISO);
  const from = parsed.filters.from || defaults.from;
  const to = parsed.filters.to || defaults.to;

  // 超过 180 天或倒置的区间按「最近 180 天」收窄，避免把非法范围透传给后端（§3.4）。
  const span = diffInDays(from, to);
  const reversed = span !== null && span < 0;
  const safeRange =
    span !== null && (span > 180 || span < 0)
      ? { from: addDaysISO(todayISO, -179), to: todayISO }
      : { from, to };
  const filterNotice = reversed ? "结束日期早于开始日期，已按近 180 天显示" : null;

  const filters = { ...parsed.filters, from: safeRange.from, to: safeRange.to };
  const page = parsed.page;
  const pageSize = parsed.pageSize;

  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=%2Fsystem%2Faudit");

  const permissions = new Set(session.user.permissions);
  const query = buildAuditQuery(filters, page, pageSize);

  // 列表、统计、字典互不依赖，并行取数（FE-01）。
  const [logsResult, statsResult, optionsResult] = await Promise.all([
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
      filterNotice={filterNotice}
    />
  );
}
