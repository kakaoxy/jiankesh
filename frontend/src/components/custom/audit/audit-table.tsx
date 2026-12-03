"use client";

import { UserAvatar } from "@/components/custom/user-avatar";
import { cn } from "@/lib/utils";
import { formatAuditTime } from "@/lib/format";
import type { AuditLogItem } from "@/lib/api/audit";

const COLUMNS = [
  { key: "time", label: "时间", width: "128px", align: "left" },
  { key: "actor", label: "操作人", width: "128px", align: "left" },
  { key: "module", label: "模块", width: "112px", align: "left" },
  { key: "action", label: "动作", width: "116px", align: "left" },
  { key: "object", label: "对象", width: "auto", align: "left" },
  { key: "ip", label: "IP", width: "120px", align: "left" },
  { key: "result", label: "结果", width: "82px", align: "left" },
  { key: "detail", label: "详情", width: "66px", align: "right" },
] as const;

/**
 * 操作日志表格（阶段 5 §3.5）：只读，行高 50、表头 48，失败行浅红底。
 * 不复用 DataTable —— 其表头底色与行高与画板差异较大。
 */
export function AuditTable({
  items,
  loading,
  onView,
  empty,
  error,
  onRetry,
}: {
  items: AuditLogItem[];
  loading?: boolean;
  onView: (item: AuditLogItem) => void;
  empty: React.ReactNode;
  error?: React.ReactNode;
  onRetry?: () => void;
}) {
  return (
    <div
      tabIndex={0}
      aria-label="操作日志表格"
      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-focus"
    >
      <table
        className="w-full border-collapse text-left"
        style={{ minWidth: 1020, tableLayout: "fixed" }}
      >
        <colgroup>
          {COLUMNS.map((column) => (
            <col key={column.key} style={column.width === "auto" ? undefined : { width: column.width }} />
          ))}
        </colgroup>
        <thead>
          <tr className="h-12 bg-surface-raised">
            {COLUMNS.map((column, index) => (
              <th
                key={column.key}
                scope="col"
                className={cn(
                  "text-[10.5px] font-semibold tracking-[0.02em] whitespace-nowrap text-muted-foreground",
                  index === 0 ? "pl-4" : index === COLUMNS.length - 1 ? "pr-4 text-right" : "px-3",
                )}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 9 }).map((_, index) => (
                <tr key={`skeleton-${index}`} className="h-[50px] border-t border-divider-soft">
                  {COLUMNS.map((column) => (
                    <td key={column.key} className="px-3">
                      <span
                        aria-hidden="true"
                        className="block h-[11px] w-full max-w-[120px] animate-pulse rounded bg-surface-soft"
                      />
                    </td>
                  ))}
                </tr>
              ))
            : null}
          {!loading && error ? (
            <tr className="border-t border-divider-soft">
              <td colSpan={COLUMNS.length} className="p-0">
                {error}
              </td>
            </tr>
          ) : null}
          {!loading && !error && items.length === 0 ? (
            <tr className="border-t border-divider-soft">
              <td colSpan={COLUMNS.length} className="p-0">
                {empty}
              </td>
            </tr>
          ) : null}
          {!loading && !error
            ? items.map((item) => (
                <tr
                  key={item.id}
                  className={cn(
                    "h-[50px] border-t border-divider-soft transition-colors",
                    item.result === "failure" ? "bg-danger-row" : "hover:bg-surface-raised",
                  )}
                >
                  <td className="pl-4 text-[11px] whitespace-nowrap text-muted-foreground">
                    <span className="font-mono tabular-nums">{formatAuditTime(item.occurred_at)}</span>
                  </td>
                  <td className="px-3">
                    {item.actor ? (
                      <span className="flex items-center gap-2">
                        <UserAvatar name={item.actor.name} size={24} />
                        <span className="truncate text-[11.5px] font-semibold text-foreground">
                          {item.actor.name}
                        </span>
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[9px] font-semibold text-muted-foreground"
                        >
                          系
                        </span>
                        <span className="text-[11.5px] font-semibold text-muted-foreground">系统</span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 text-[11px] text-muted-foreground">{item.module}</td>
                  <td className="px-3">
                    <span className="inline-flex items-center gap-0 text-[11.5px] font-semibold text-foreground">
                      <span className="truncate">{item.action}</span>
                      {item.sensitive ? (
                        <span className="ml-[5px] shrink-0 rounded-[3px] border border-primary-border px-[3px] text-[8px] leading-[14px] text-primary-text">
                          敏感
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="px-3">
                    <span
                      className="block truncate text-[11px] text-foreground"
                      title={item.object_name ?? undefined}
                    >
                      {item.object_name ?? "—"}
                    </span>
                  </td>
                  <td className="px-3 text-[10.5px] whitespace-nowrap text-text-faint">
                    <span className="font-mono tabular-nums">{item.ip ?? "—"}</span>
                  </td>
                  <td className="px-3">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-[7px] py-[2px] text-[9.5px] font-semibold",
                        item.result === "success"
                          ? "bg-status-production text-status-production-foreground"
                          : "bg-danger-soft text-danger-deep",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1 rounded-full",
                          item.result === "success" ? "bg-success" : "bg-danger",
                        )}
                      />
                      {item.result === "success" ? "成功" : "失败"}
                    </span>
                  </td>
                  <td className="pr-4 text-right">
                    <button
                      type="button"
                      onClick={() => onView(item)}
                      className="rounded-[4px] text-[10.5px] font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                    >
                      查看
                    </button>
                  </td>
                </tr>
              ))
            : null}
        </tbody>
      </table>
      {!loading && error && onRetry ? (
        <span className="sr-only">表格加载失败，可重试</span>
      ) : null}
    </div>
  );
}
