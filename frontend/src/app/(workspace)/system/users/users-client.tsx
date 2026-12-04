"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { DataPagination } from "@/components/custom/data-pagination";
import { ErrorState } from "@/components/custom/empty-state";
import { PageHeader } from "@/components/custom/page-header";
import { useToast } from "@/components/custom/toast";
import { ResetPasswordDialog } from "@/components/custom/users/reset-password-dialog";
import { UserDrawer } from "@/components/custom/users/user-drawer";
import { UserStats } from "@/components/custom/users/user-stats";
import { UserTable, UserTableEmpty } from "@/components/custom/users/user-table";
import { UserToolbar, type UserFilters } from "@/components/custom/users/user-toolbar";
import type { AssignableRole, DepartmentItem, UserResponse, UserStats as UserStatsData } from "@/lib/api/users";
import { exportUsers, setUserEnabled } from "@/lib/api/users";
import { cn } from "@/lib/utils";

export type UsersPageData = {
  users: UserResponse[];
  total: number;
  page: number;
  pageSize: number;
  stats: UserStatsData | null;
  departments: DepartmentItem[];
  roles: AssignableRole[];
  filters: UserFilters;
  tableFailed: boolean;
  currentUserId: number;
  permissions: {
    create: boolean;
    update: boolean;
    disable: boolean;
    resetPassword: boolean;
    export: boolean;
  };
  demo: boolean;
  /** 刷新后按地址栏还原抽屉（§4.1 `?drawer=create` / `?drawer=edit&id=`）。 */
  initialDrawer: "create" | { mode: "edit"; id: number } | null;
  /** 深链编辑的用户可能不在当前分页，由服务端单独取回。 */
  initialDrawerUser?: UserResponse | null;
  /** 部门/角色字典失败时，新建用户表单无法选择必填项。 */
  lookupsFailed: boolean;
};

type DrawerState = { mode: "create" } | { mode: "edit"; user: UserResponse } | null;

export function UsersClient(props: UsersPageData) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = React.useTransition();
  // demo 模式只读：页面数据来自 MOCK，任何写操作都不得触达真实 API（03-用户管理 §4）。
  // update 保留为 true 仅用于打开抽屉查看 mock 用户，抽屉内的保存/重置密码会被禁用。
  const readOnly = props.demo;
  const effectivePermissions = readOnly
    ? {
        create: false,
        update: props.permissions.update,
        disable: false,
        resetPassword: false,
        export: false,
      }
    : props.permissions;

  function rejectWriteInDemo(): boolean {
    if (!readOnly) return false;
    toast({ title: "演示模式只读，操作不会生效", variant: "error" });
    return true;
  }
  const [drawer, setDrawer] = React.useState<DrawerState>(() => {
    const initial = props.initialDrawer;
    if (initial === "create") return { mode: "create" };
    if (initial !== null) {
      const target =
        props.initialDrawerUser?.id === initial.id
          ? props.initialDrawerUser
          : props.users.find((user) => user.id === initial.id);
      return target ? { mode: "edit", user: target } : null;
    }
    return null;
  });
  const [pendingDisable, setPendingDisable] = React.useState<UserResponse | null>(null);
  const [resetTarget, setResetTarget] = React.useState<UserResponse | null>(null);
  const [exporting, setExporting] = React.useState(false);

  const hasFilters =
    props.filters.q !== "" ||
    props.filters.role !== "" ||
    props.filters.status !== "" ||
    props.filters.department !== "";

  function buildQuery(patch: Partial<UserFilters & { page: number }>) {
    const next = new URLSearchParams();
    const q = patch.q ?? props.filters.q;
    const role = patch.role ?? props.filters.role;
    const status = patch.status ?? props.filters.status;
    const department = patch.department ?? props.filters.department;
    const page = patch.page ?? 1;
    if (q) next.set("q", q);
    if (role) next.set("role", role);
    if (status) next.set("status", status);
    if (department) next.set("department", department);
    if (page > 1) next.set("page", String(page));
    const text = next.toString();
    return text ? `/system/users?${text}` : "/system/users";
  }

  // 筛选与翻页用 push 写入历史，浏览器后退才能回到上一组条件（阶段 3 §3.3）。
  function navigate(patch: Partial<UserFilters & { page: number }>) {
    startTransition(() => {
      router.push(buildQuery(patch), { scroll: false });
    });
  }

  function resetFilters() {
    startTransition(() => {
      router.push("/system/users", { scroll: false });
    });
  }

  function syncDrawerParam(mode: "create" | "edit" | null, id?: number) {
    // 抽屉开关不触发服务端重新取数，只同步地址栏便于刷新还原（阶段 3 §4.1）。
    const url = new URL(window.location.href);
    if (mode === "create") {
      url.searchParams.set("drawer", "create");
      url.searchParams.delete("id");
    } else if (mode === "edit" && id !== undefined) {
      url.searchParams.set("drawer", "edit");
      url.searchParams.set("id", String(id));
    } else {
      url.searchParams.delete("drawer");
      url.searchParams.delete("id");
    }
    window.history.replaceState(null, "", url.toString());
  }

  function openCreate() {
    setDrawer({ mode: "create" });
    syncDrawerParam("create");
  }

  function openEdit(user: UserResponse) {
    setDrawer({ mode: "edit", user });
    syncDrawerParam("edit", user.id);
  }

  function closeDrawer() {
    setDrawer(null);
    syncDrawerParam(null);
  }

  async function toggleEnabled(user: UserResponse) {
    if (rejectWriteInDemo()) return;
    const enabled = user.status !== "active";
    try {
      await setUserEnabled(user.id, enabled);
      toast({ title: enabled ? "已启用账号" : "已停用账号" });
      // 状态筛选下该行已不再匹配，回第 1 页避免停在空列表（阶段 3 §3.6）。
      // 已在第 1 页时地址不变，只能靠 refresh 让服务端按新状态重新取数。
      if (props.filters.status !== "" && props.filters.status !== (enabled ? "active" : "disabled")) {
        if (props.page !== 1) navigate({ page: 1 });
        else startTransition(() => router.refresh());
        return;
      }
      startTransition(() => router.refresh());
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : "操作失败，请稍后重试";
      toast({ title: message, variant: "error" });
    }
  }

  async function handleExport() {
    if (rejectWriteInDemo()) return;
    setExporting(true);
    try {
      const filter = {
        q: props.filters.q || null,
        role: props.filters.role || null,
        status: props.filters.status || null,
        department: props.filters.department ? Number(props.filters.department) : null,
      };
      const { blob, filename } = await exportUsers(filter);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast({ title: "已开始导出" });
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : "导出失败，请稍后重试。";
      toast({ title: message, variant: "error" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      {props.demo ? (
        <span className="fixed top-3 right-4 z-50 rounded-full bg-status-mock px-3 py-1 text-[10px] font-bold tracking-[0.08em] text-status-mock-foreground">
          MOCK
        </span>
      ) : null}

      <PageHeader
        eyebrow="SYSTEM / ACCESS CONTROL"
        title="用户管理"
        description="管理账号、角色与数据范围。一人可多角色，权限按“功能权限 + 数据范围”计算。"
        actions={
          <>
            {effectivePermissions.export ? (
              <ActionButton variant="secondary" onClick={handleExport} disabled={exporting}>
                {exporting ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <Download aria-hidden="true" />
                )}
                {exporting ? "导出中…" : "导出名单"}
              </ActionButton>
            ) : null}
            {effectivePermissions.create ? (
              <ActionButton onClick={openCreate} disabled={props.lookupsFailed}>
                <Plus aria-hidden="true" />
                新建用户
              </ActionButton>
            ) : null}
          </>
        }
      />

      {props.lookupsFailed ? (
        <div
          role="alert"
          className="rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2 text-[10.5px] text-primary-text"
        >
          部门或角色字典加载失败，新建用户暂不可用；请刷新页面重试。
        </div>
      ) : null}

      <UserStats stats={props.stats} loading={isPending && props.stats === null} />

      <div className="mt-5 overflow-hidden rounded-[10px] border border-border bg-card shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <UserToolbar
          filters={props.filters}
          total={props.tableFailed ? null : props.total}
          roles={props.roles}
          departments={props.departments}
          onChange={(patch) => navigate(patch)}
          onReset={resetFilters}
        />

        <div
          aria-hidden="true"
          className={cn(
            "h-[2px] w-full overflow-hidden transition-opacity",
            isPending ? "opacity-100" : "opacity-0",
          )}
        >
          <div className="h-full w-1/3 animate-pulse bg-primary" />
        </div>

        {props.tableFailed ? (
          <ErrorState
            title="加载失败，请稍后重试"
            className="min-h-[240px]"
            onRetry={() => startTransition(() => router.refresh())}
          />
        ) : (
          <UserTable
            users={props.users}
            currentUserId={props.currentUserId}
            permissions={effectivePermissions}
            onEdit={openEdit}
            onAction={(action, user) => {
              if (rejectWriteInDemo()) return;
              if (action === "reset-password") setResetTarget(user);
              else if (action === "disable") setPendingDisable(user);
              else void toggleEnabled(user);
            }}
            empty={
              <UserTableEmpty
                hasFilters={hasFilters}
                canCreate={effectivePermissions.create}
                onCreate={openCreate}
                onClearFilters={resetFilters}
              />
            }
          />
        )}

        <DataPagination
          page={props.page}
          pageSize={props.pageSize}
          total={props.total}
          visibleCount={props.users.length}
          onNavigate={(next) => navigate({ page: next })}
        />
      </div>

      {drawer ? (
        <UserDrawer
          key={drawer.mode === "edit" ? `edit-${drawer.user.id}` : "create"}
          mode={drawer.mode}
          user={drawer.mode === "edit" ? drawer.user : undefined}
          roles={props.roles}
          departments={props.departments}
          currentUserId={props.currentUserId}
          canResetPassword={effectivePermissions.resetPassword}
          readOnly={readOnly}
          onClose={closeDrawer}
          onSaved={(message) => {
            closeDrawer();
            toast({ title: message });
            startTransition(() => router.refresh());
          }}
          onResetPassword={(user) => {
            setResetTarget(user);
          }}
        />
      ) : null}

      {pendingDisable ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setPendingDisable(null);
          }}
          title="停用账号"
          description={`停用后该账号将无法登录，历史操作记录保留。确认停用 ${pendingDisable.name}（${pendingDisable.account}）？`}
          confirmText="停用账号"
          destructive
          onConfirm={() => {
            const target = pendingDisable;
            setPendingDisable(null);
            void toggleEnabled(target);
          }}
        />
      ) : null}

      {resetTarget ? (
        <ResetPasswordDialog
          user={resetTarget}
          onClose={() => setResetTarget(null)}
          onDone={() => {
            setResetTarget(null);
            // 抽屉内重置后不关闭抽屉，只在抽屉上方给出提示（§4.6）。
            if (drawer) toast({ title: "密码已重置" });
            startTransition(() => router.refresh());
          }}
        />
      ) : null}
    </>
  );
}
