import { apiFetch } from "@/lib/api-client";
import type { components } from "@/types/api";

export type UserResponse = components["schemas"]["UserResponse"];
export type UserStats = components["schemas"]["UserStats"];
export type PaginatedUsers = components["schemas"]["PaginatedUsers"];
export type UserFilter = components["schemas"]["UserFilter"];
export type UserCreate = components["schemas"]["UserCreate"];
export type UserUpdate = components["schemas"]["UserUpdate"];
export type ResetPasswordResponse = components["schemas"]["ResetPasswordResponse"];
export type AssignableRole = components["schemas"]["AssignableRole"];
export type DepartmentItem = components["schemas"]["DepartmentItem"];

export type UserListQuery = {
  q?: string;
  role?: string;
  status?: string;
  department?: string;
  page?: number;
  page_size?: number;
};

function toQueryString(query: UserListQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function fetchUsers(query: UserListQuery): Promise<PaginatedUsers> {
  return apiFetch<PaginatedUsers>(`/users${toQueryString(query)}`);
}

export function fetchUserStats(): Promise<UserStats> {
  return apiFetch<UserStats>("/users/stats");
}

export function fetchUser(id: number): Promise<UserResponse> {
  return apiFetch<UserResponse>(`/users/${id}`);
}

export function fetchDepartments(): Promise<DepartmentItem[]> {
  return apiFetch<DepartmentItem[]>("/departments");
}

export function fetchAssignableRoles(): Promise<AssignableRole[]> {
  return apiFetch<AssignableRole[]>("/roles?scope=assignable");
}

export function createUser(payload: UserCreate): Promise<UserResponse> {
  return apiFetch<UserResponse>("/users", { method: "POST", body: payload });
}

export function updateUser(id: number, payload: UserUpdate): Promise<UserResponse> {
  return apiFetch<UserResponse>(`/users/${id}`, { method: "PATCH", body: payload });
}

export function updateUserRoles(id: number, roleIds: number[]): Promise<UserResponse> {
  return apiFetch<UserResponse>(`/users/${id}/roles`, { method: "PUT", body: { role_ids: roleIds } });
}

export function setUserEnabled(id: number, enabled: boolean): Promise<UserResponse> {
  return apiFetch<UserResponse>(`/users/${id}/${enabled ? "enable" : "disable"}`, { method: "POST" });
}

export function resetUserPassword(id: number): Promise<ResetPasswordResponse> {
  return apiFetch<ResetPasswordResponse>(`/users/${id}/reset-password`, { method: "POST" });
}

/** 导出走 fetch + blob，需要读取 Content-Disposition 文件名，因此不复用 apiFetch。 */
/** 导出只带筛选条件；分页与每页条数由后端忽略（§5.6 最多 10000 行）。 */
export type UserExportFilter = Pick<UserFilter, "q" | "role" | "status" | "department">;

export async function exportUsers(
  filter: UserExportFilter,
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch("/api/v1/users/export", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(filter),
  });
  if (!response.ok) {
    let message = "导出失败，请稍后重试。";
    let code = response.status;
    try {
      const json = (await response.json()) as { code?: number; message?: string };
      if (typeof json.message === "string") message = json.message;
      if (typeof json.code === "number") code = json.code;
    } catch {
      // 保持默认文案。
    }
    const error = new Error(message) as Error & { code: number; status: number };
    error.code = code;
    error.status = response.status;
    throw error;
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="?([^";]+)"?/.exec(disposition);
  return { blob: await response.blob(), filename: match?.[1] ?? "users.csv" };
}
