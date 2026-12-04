import { apiFetch } from "@/lib/api-client";
import type { components, operations } from "@/types/api";

export type AuditLogItem = components["schemas"]["AuditLogItem"];
export type AuditLogDetail = components["schemas"]["AuditLogDetail"];
export type AuditLogList = components["schemas"]["AuditLogList"];
export type AuditStats = components["schemas"]["AuditStats"];
export type AuditExportTask = components["schemas"]["ExportTask"];
export type AuditOptions = components["schemas"]["AuditOptions"];

/** 查询参数直接取 OpenAPI 生成类型（FE-03），禁止手写第二份。 */
export type AuditListQuery = NonNullable<
  operations["read_audit_logs_api_v1_audit_logs_get"]["parameters"]["query"]
>;

function toQueryString(query: AuditListQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function fetchAuditLogs(query: AuditListQuery): Promise<AuditLogList> {
  return apiFetch<AuditLogList>(`/audit-logs${toQueryString(query)}`);
}

export function fetchAuditStats(): Promise<AuditStats> {
  return apiFetch<AuditStats>("/audit-logs/stats?range=today");
}

export function fetchAuditOptions(): Promise<AuditOptions> {
  return apiFetch<AuditOptions>("/audit-logs/options");
}

export function fetchAuditLog(id: number): Promise<AuditLogDetail> {
  return apiFetch<AuditLogDetail>(`/audit-logs/${id}`);
}

export function createAuditExport(query: AuditListQuery): Promise<AuditExportTask> {
  return apiFetch<AuditExportTask>("/audit-logs/export", {
    method: "POST",
    body: { ...query, page: undefined, page_size: undefined },
  });
}

export function fetchAuditExportTask(taskId: string): Promise<AuditExportTask> {
  return apiFetch<AuditExportTask>(`/audit-logs/export/${taskId}`);
}
