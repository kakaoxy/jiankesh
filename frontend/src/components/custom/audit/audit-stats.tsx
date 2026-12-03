"use client";

import { cn } from "@/lib/utils";
import type { AuditStats } from "@/lib/api/audit";

type StatItem = {
  label: string;
  value: number | null;
  aside: React.ReactNode;
};

/**
 * 三张统计卡：数值全部来自 `GET /audit-logs/stats`，前端不自行推算（阶段 5 §3.3）。
 * 加载中显示骨架；失败时数值为 `—`，不影响下方表格。
 */
export function AuditStats({ stats, loading }: { stats: AuditStats | null; loading?: boolean }) {
  const items: StatItem[] = [
    {
      label: "今日操作",
      value: stats?.today_operations ?? null,
      aside:
        stats?.today_delta_percent === null || stats?.today_delta_percent === undefined ? (
          <span className="text-[9.5px] text-text-faint">—</span>
        ) : (
          <span
            className={cn(
              "rounded-full px-[6px] py-[2px] text-[9.5px] font-semibold",
              stats.today_delta_percent >= 0
                ? "bg-status-production text-status-production-foreground"
                : "bg-danger-soft text-danger-deep",
            )}
          >
            {stats.today_delta_percent >= 0 ? "+" : ""}
            {stats.today_delta_percent}%
          </span>
        ),
    },
    {
      label: "敏感操作",
      value: stats?.sensitive_today ?? null,
      aside: (
        <span className="text-[9.5px] text-primary-text">
          近 7 天 {stats ? stats.sensitive_7d : "—"} 次
        </span>
      ),
    },
    {
      label: "失败操作",
      value: stats?.failed_today ?? null,
      aside: <span className="text-[9.5px] text-danger-deep">需关注</span>,
    },
  ];

  return (
    <div className="mt-[18px] grid grid-cols-3 gap-3 max-[960px]:grid-cols-1">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-[10px] border border-border bg-card px-4 py-[14px]"
        >
          <div className="flex items-baseline justify-between gap-2">
            <p className="m-0 text-[10.5px] text-muted-foreground">{item.label}</p>
            {loading && !stats ? (
              <span aria-hidden="true" className="h-[14px] w-10 animate-pulse rounded bg-surface-soft" />
            ) : (
              item.aside
            )}
          </div>
          {loading && !stats ? (
            <span
              aria-hidden="true"
              className="mt-[5px] block h-7 w-12 animate-pulse rounded bg-surface-soft"
            />
          ) : (
            <p className="mt-[5px] mb-0 font-mono text-2xl font-bold tabular-nums text-foreground">
              {item.value === null ? "—" : item.value.toLocaleString("zh-CN")}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
