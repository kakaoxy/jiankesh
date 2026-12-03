import type { AssignableRole, UserResponse } from "@/lib/api/users";

/** 数据范围词表：与 `backend/app/core/permissions.py` 的 DataScope 一一对应（阶段 3 §3.5）。 */
export const SCOPE_LABELS: Record<string, string> = {
  all: "全量数据",
  all_orders: "全部订单",
  finance: "财务数据 + 必要订单",
  department: "本部门及下属",
  self_store: "仅本人订单及维护门店",
  self: "仅本人",
};

export function scopeLabel(scope: string): string {
  return SCOPE_LABELS[scope] ?? scope;
}

/** 多角色数据范围按并集展示，用 ` + ` 连接；顺序固定为权限从大到小。 */
const SCOPE_ORDER = ["all", "all_orders", "finance", "department", "self_store", "self"];

export function mergedScopeLabel(roles: Array<{ data_scope: string }>): string {
  const scopes = Array.from(new Set(roles.map((role) => role.data_scope)));
  if (scopes.length === 0) return "未分配";
  if (scopes.includes("all")) return SCOPE_LABELS.all;
  const ordered = SCOPE_ORDER.filter((scope) => scopes.includes(scope));
  const rest = scopes.filter((scope) => !SCOPE_ORDER.includes(scope));
  return [...ordered, ...rest].map(scopeLabel).join(" + ");
}

/** 角色胶囊配色（阶段 3 §3.5）。未知角色回退中性灰。 */
const ROLE_TONES: Record<string, string> = {
  admin: "bg-primary-soft-strong text-primary-text",
  operations: "bg-status-development text-status-development-foreground",
  finance: "bg-status-integrated text-status-integrated-foreground",
  sales: "bg-status-planned text-status-planned-foreground",
};

export function roleTone(code: string): string {
  return ROLE_TONES[code] ?? ROLE_TONES.sales;
}

/** 头像配色按首个角色；停用与待激活优先于角色（阶段 3 §3.5）。 */
export function avatarTone(user: Pick<UserResponse, "status" | "roles">): string {
  if (user.status === "pending") return "bg-status-mock text-status-mock-foreground";
  if (user.status === "disabled") return "bg-surface-soft text-muted-foreground";
  const code = user.roles[0]?.code ?? "";
  if (code === "admin") return "bg-primary-soft-strong text-primary-text";
  if (code === "operations") return "bg-avatar-blue text-status-development-foreground";
  if (code === "finance") return "bg-status-integrated text-status-integrated-foreground";
  return "bg-surface-soft text-foreground";
}

export function roleDescription(role: AssignableRole): string {
  return role.description ?? scopeLabel(role.data_scope);
}
