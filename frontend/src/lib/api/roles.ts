import { apiFetch } from "@/lib/api-client";
import type { components } from "@/types/api";

export type RoleSummary = components["schemas"]["RoleSummary"];
export type RoleDetail = components["schemas"]["RoleDetail"];
export type RoleListResponse = components["schemas"]["RoleListResponse"];
export type RolePermissionState = components["schemas"]["RolePermissionState"];
export type PermissionCatalog = components["schemas"]["PermissionCatalog"];
export type PermissionGroup = components["schemas"]["PermissionGroup"];
export type PermissionResource = components["schemas"]["PermissionResource"];
export type PermissionDefinition = components["schemas"]["PermissionDefinition"];
export type RoleCreate = components["schemas"]["RoleCreate"];
export type RoleUpdate = components["schemas"]["RoleUpdate"];
export type PermissionUpdate = components["schemas"]["PermissionUpdate"];
export type RoleMember = components["schemas"]["RoleMember"];
export type RoleMemberList = components["schemas"]["RoleMemberList"];
export type RemoveMemberResponse = components["schemas"]["RemoveMemberResponse"];
export type DataScope = components["schemas"]["DataScope"];

export function fetchPermissionCatalog(): Promise<PermissionCatalog> {
  return apiFetch<PermissionCatalog>("/permissions");
}

export function fetchRoles(): Promise<RoleListResponse> {
  return apiFetch<RoleListResponse>("/roles");
}

export function fetchRole(id: number): Promise<RoleDetail> {
  return apiFetch<RoleDetail>(`/roles/${id}`);
}

export function fetchRoleMembers(
  id: number,
  query: { page?: number; page_size?: number } = {},
): Promise<RoleMemberList> {
  const params = new URLSearchParams();
  if (query.page && query.page > 1) params.set("page", String(query.page));
  if (query.page_size) params.set("page_size", String(query.page_size));
  const text = params.toString();
  return apiFetch<RoleMemberList>(`/roles/${id}/members${text ? `?${text}` : ""}`);
}

export function createRole(payload: RoleCreate): Promise<RoleDetail> {
  return apiFetch<RoleDetail>("/roles", { method: "POST", body: payload });
}

export function updateRole(id: number, payload: RoleUpdate): Promise<RoleDetail> {
  return apiFetch<RoleDetail>(`/roles/${id}`, { method: "PATCH", body: payload });
}

/** 权限与数据范围的唯一写入口（阶段 4 §4.3）。 */
export function saveRolePermissions(id: number, payload: PermissionUpdate): Promise<RoleDetail> {
  return apiFetch<RoleDetail>(`/roles/${id}/permissions`, { method: "PUT", body: payload });
}

export function deleteRole(id: number): Promise<void> {
  return apiFetch<void>(`/roles/${id}`, { method: "DELETE" });
}

export function removeRoleMember(id: number, userId: number): Promise<RemoveMemberResponse> {
  return apiFetch<RemoveMemberResponse>(`/roles/${id}/members/${userId}`, { method: "DELETE" });
}
