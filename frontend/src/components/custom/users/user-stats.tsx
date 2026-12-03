"use client";

import { StatCard } from "@/components/custom/stat-card";
import type { UserStats } from "@/lib/api/users";

/**
 * 四张统计卡：数值全部来自后端一次聚合，前端不自行推算（阶段 3 §3.3）。
 */
export function UserStats({ stats, loading }: { stats: UserStats | null; loading?: boolean }) {
  const items: Array<{ label: string; value: number | string }> = [
    { label: "用户总数", value: stats?.total_users ?? "—" },
    { label: "已启用", value: stats?.active_users ?? "—" },
    { label: "已停用", value: stats?.disabled_users ?? "—" },
    { label: "待激活", value: stats?.pending_users ?? "—" },
  ];

  return (
    <div className="metric-grid mt-5 grid grid-cols-4 gap-3">
      {items.map((item) => (
        <StatCard
          key={item.label}
          label={item.label}
          value={item.value}
          hint={loading && !stats ? " " : undefined}
          className={loading && !stats ? "animate-pulse" : undefined}
        />
      ))}
    </div>
  );
}
