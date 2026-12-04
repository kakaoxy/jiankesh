import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { UsersClient } from "./users-client";
import type { UserFilters } from "@/components/custom/users/user-toolbar";
import type {
  AssignableRole,
  DepartmentItem,
  PaginatedUsers,
  UserResponse,
  UserStats,
} from "@/lib/api/users";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";
import {
  MOCK_ASSIGNABLE_ROLES,
  MOCK_DEPARTMENTS,
  MOCK_USERS,
  MOCK_USER_STATS,
} from "@/mocks/users";

// 父级布局按会话鉴权阻塞渲染，本页随之为阻塞式路由。
export const instant = false;

export const metadata: Metadata = {
  title: "用户管理 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parsePage(raw: string): number {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

const STATUS_VALUES = new Set(["active", "disabled", "pending"]);
const ROLE_CODE_PATTERN = /^[a-z0-9_]{3,32}$/;

function parseStatus(raw: string): string {
  const value = raw.trim();
  return STATUS_VALUES.has(value) ? value : "";
}

function parseRole(raw: string): string {
  const value = raw.trim();
  return ROLE_CODE_PATTERN.test(value) ? value : "";
}

function parseDepartment(raw: string): string {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? String(value) : "";
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const demo = first(params, "demo") === "1" && process.env.NODE_ENV !== "production";

  const filters: UserFilters = {
    q: first(params, "q"),
    role: parseRole(first(params, "role")),
    status: parseStatus(first(params, "status")),
    department: parseDepartment(first(params, "department")),
  };
  const page = parsePage(first(params, "page"));
  const pageSize = 9;
  const drawerParam = first(params, "drawer");
  const drawerId = Number.parseInt(first(params, "id"), 10);

  const session = await getCurrentUser();
  if (!session) {
    // 保留完整路径（含筛选/分页/抽屉参数），登录后可回到同一视图。
    const currentPath = (await headers()).get("x-current-path") ?? "/system/users";
    redirect(`/login?returnTo=${encodeURIComponent(currentPath)}`);
  }

  const permissions = new Set(session.user.permissions);
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.role) query.set("role", filters.role);
  if (filters.status) query.set("status", filters.status);
  if (filters.department) query.set("department", filters.department);
  query.set("page", String(page));
  query.set("page_size", String(pageSize));

  // 四个接口互不依赖，并行取数以消除瀑布（FE-01）。
  const [usersResult, statsResult, departmentsResult, rolesResult, editUserResult] = demo
    ? [
        {
          ok: true as const,
          data: {
            items: MOCK_USERS,
            total: MOCK_USERS.length,
            page: 1,
            page_size: MOCK_USERS.length,
          },
        },
        { ok: true as const, data: MOCK_USER_STATS },
        { ok: true as const, data: MOCK_DEPARTMENTS },
        { ok: true as const, data: MOCK_ASSIGNABLE_ROLES },
        {
          ok: true as const,
          data: MOCK_USERS.find((user) => user.id === drawerId) ?? null,
        },
      ]
    : await Promise.all([
        serverGet<PaginatedUsers>(`/users?${query.toString()}`),
        serverGet<UserStats>("/users/stats"),
        serverGet<DepartmentItem[]>("/departments"),
        serverGet<AssignableRole[]>("/roles?scope=assignable"),
        drawerParam === "edit" && Number.isFinite(drawerId)
          ? serverGet<UserResponse>(`/users/${drawerId}`)
          : Promise.resolve(null),
      ]);

  const users = usersResult.ok ? usersResult.data.items : [];
  const total = usersResult.ok ? usersResult.data.total : 0;

  return (
    <UsersClient
      users={users}
      total={total}
      page={page}
      pageSize={pageSize}
      stats={statsResult.ok ? statsResult.data : null}
      departments={departmentsResult.ok ? departmentsResult.data : []}
      roles={rolesResult.ok ? rolesResult.data : []}
      filters={filters}
      tableFailed={!usersResult.ok}
      currentUserId={session.user.id}
      permissions={{
        create: permissions.has("system.user.create"),
        update: permissions.has("system.user.update"),
        disable: permissions.has("system.user.disable"),
        resetPassword: permissions.has("system.user.reset_password"),
        export: permissions.has("system.user.export"),
      }}
      demo={demo}
      initialDrawerUser={editUserResult?.ok ? editUserResult.data : null}
      lookupsFailed={!departmentsResult.ok || !rolesResult.ok}
      initialDrawer={
        drawerParam === "create"
          ? "create"
          : drawerParam === "edit" && Number.isFinite(drawerId)
            ? { mode: "edit", id: drawerId }
            : null
      }
    />
  );
}
