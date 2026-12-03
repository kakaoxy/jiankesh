import type { AuditLogDetail } from "@/lib/api/audit";

export type DiffRow = {
  key: string;
  label: string;
  before: unknown;
  after: unknown;
  changed: boolean;
};

/** 对象/数组按等宽 JSON 展示；标量直接转字符串。 */
export function formatJson(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value === "" ? "—" : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.length === 0 ? "—" : value.map((item) => displayValue(item)).join("、");
  }
  return formatJson(value);
}

/**
 * 字段级 diff（阶段 5 §3.7）：取 before/after 顶层键并集，字段名优先用后端
 * `field_labels`，未知键回退原始 key。
 */
export function buildDiff(detail: Pick<AuditLogDetail, "before_json" | "after_json" | "field_labels">): DiffRow[] {
  const before = (detail.before_json ?? {}) as Record<string, unknown>;
  const after = (detail.after_json ?? {}) as Record<string, unknown>;
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));
  const labels = detail.field_labels ?? {};
  return keys.map((key) => {
    const beforeValue = before[key];
    const afterValue = after[key];
    return {
      key,
      label: labels[key] ?? key,
      before: beforeValue,
      after: afterValue,
      changed: JSON.stringify(beforeValue ?? null) !== JSON.stringify(afterValue ?? null),
    };
  });
}

export function hasSnapshot(detail: Pick<AuditLogDetail, "before_json" | "after_json">): boolean {
  return Boolean(detail.before_json || detail.after_json);
}
