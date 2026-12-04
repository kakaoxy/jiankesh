import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { RolesClient } from "./roles-client";
import type { RoleTabKey } from "@/components/custom/roles/role-detail";
import type {
  PermissionCatalog,
  RoleDetail,
  RoleListResponse,
  RoleMemberList,
} from "@/lib/api/roles";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";
import {
  MOCK_PERMISSION_CATALOG,
  MOCK_ROLE_LIST,
  MOCK_ROLE_MEMBERS,
  mockRoleDetail,
} from "@/mocks/roles";

// 父级布局按会话鉴权阻塞渲染，本页随之为阻塞式路由。
export const instant = false;

export const metadata: Metadata = {
  title: "角色与权限 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;

const TABS: RoleTabKey[] = ["permissions", "scope", "members"];
const PAGE_SIZE = 9;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parsePositive(raw: string, fallback: number): number {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const demo = first(params, "demo") === "1" && process.env.NODE_ENV !== "production";
  const tabParam = first(params, "tab") as RoleTabKey;
  const tab: RoleTabKey = TABS.includes(tabParam) ? tabParam : "permissions";
  const page = parsePositive(first(params, "page"), 1);
  const roleIdParam = Number.parseInt(first(params, "roleId"), 10);

  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=%2Fsystem%2Froles");

  // 角色列表与权限字典互不依赖，第一段并行取数（FE-01）。
  const [rolesResult, catalogResult] = demo
    ? [
        { ok: true as const, data: MOCK_ROLE_LIST },
        { ok: true as const, data: MOCK_PERMISSION_CATALOG },
      ]
    : await Promise.all([serverGet<RoleListResponse>("/roles"), serverGet<PermissionCatalog>("/permissions")]);

  const rolesError = !rolesResult.ok;
  const roles = rolesResult.ok ? rolesResult.data : { items: [], role_count: 0, member_total: 0 };
  const selected =
    roles.items.find((role) => role.id === roleIdParam) ?? roles.items[0] ?? null;
  // roleId 非法或已被删除：回退第一个角色，并由客户端提示一次（阶段 4 §3.5）。
  const roleMissing =
    !rolesError && Number.isFinite(roleIdParam) && !roles.items.some((role) => role.id === roleIdParam);

  // 详情与成员都依赖已选角色，第二段并行取数（FE-01）。
  const [detailResult, membersResult] = demo
    ? [
        { ok: true as const, data: selected ? mockRoleDetail(selected) : null },
        { ok: true as const, data: selected ? MOCK_ROLE_MEMBERS : null },
      ]
    : await Promise.all([
        selected
          ? serverGet<RoleDetail>(`/roles/${selected.id}`)
          : Promise.resolve({ ok: false as const, status: 404 }),
        tab === "members" && selected
          ? serverGet<RoleMemberList>(`/roles/${selected.id}/members?page=${page}&page_size=${PAGE_SIZE}`)
          : Promise.resolve({ ok: true as const, data: null }),
      ]);

  const permissions = new Set(session.user.permissions);

  return (
    <RolesClient
      roles={roles}
      rolesError={rolesError}
      catalog={catalogResult.ok ? catalogResult.data : null}
      detail={detailResult.ok ? detailResult.data : null}
      members={membersResult.ok ? membersResult.data : null}
      tab={tab}
      demo={demo}
      roleMissing={roleMissing}
      currentUserId={session.user.id}
      permissions={{
        create: permissions.has("system.role.create"),
        update: permissions.has("system.role.update"),
        delete: permissions.has("system.role.delete"),
        removeMember: permissions.has("system.user.update"),
        viewAudit: permissions.has("system.audit.view"),
      }}
    />
  );
}
