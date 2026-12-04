"use client";

import * as React from "react";
import { MoreHorizontal } from "lucide-react";

import { DataTable, type DataColumn } from "@/components/custom/data-table";
import { EmptyState } from "@/components/custom/empty-state";
import { StatusBadge, type StatusKind } from "@/components/custom/status-badge";
import { avatarTone, mergedScopeLabel, roleTone, scopeLabel } from "@/components/custom/users/role-utils";
import type { UserResponse } from "@/lib/api/users";
import { formatLastLogin } from "@/lib/format";
import { cn } from "@/lib/utils";

export type UserPermissions = {
  update: boolean;
  disable: boolean;
  resetPassword: boolean;
};

type RowAction = "reset-password" | "disable" | "enable";

export function UserTable({
  users,
  currentUserId,
  permissions,
  onEdit,
  onAction,
  empty,
}: {
  users: UserResponse[];
  currentUserId: number;
  permissions: UserPermissions;
  onEdit: (user: UserResponse) => void;
  onAction: (action: RowAction, user: UserResponse) => void;
  empty: React.ReactNode;
}) {
  const columns: DataColumn<UserResponse>[] = [
    {
      key: "user",
      header: "用户",
      width: "210px",
      render: (user) => (
        <div className="flex min-w-0 items-center gap-[10px]">
          <span
            aria-hidden="true"
            className={cn(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold",
              avatarTone(user),
            )}
          >
            {user.name.trim().slice(0, 1) || "?"}
          </span>
          <span className="flex min-w-0 flex-col gap-[2px]">
            <span
              title={user.name}
              className={cn(
                "max-w-[8em] truncate text-[12.5px] font-semibold",
                user.status === "disabled" ? "text-muted-foreground" : "text-foreground",
              )}
            >
              {user.name}
            </span>
            <span
              title={user.account}
              className="max-w-[16ch] truncate font-mono text-[10.5px] text-text-faint"
            >
              {user.account}
            </span>
          </span>
        </div>
      ),
    },
    {
      key: "phone",
      header: "联系方式",
      width: "128px",
      render: (user) => (
        <span className="font-mono text-[11.5px] text-muted-foreground">{user.phone_masked}</span>
      ),
    },
    {
      key: "roles",
      header: "角色",
      width: "178px",
      render: (user) => (
        <span className="flex flex-wrap items-center gap-1">
          {user.roles.length === 0 ? (
            <span className="text-[11.5px] text-text-faint">未分配</span>
          ) : (
            user.roles.map((role) => (
              <span
                key={role.id}
                className={cn(
                  "inline-flex items-center rounded-full px-2 py-[3px] text-[10px] font-semibold whitespace-nowrap",
                  roleTone(role.code),
                )}
              >
                {role.name}
              </span>
            ))
          )}
        </span>
      ),
    },
    {
      key: "scope",
      header: "数据范围",
      width: "168px",
      render: (user) => (
        <span
          title={mergedScopeLabel(user.roles)}
          className={cn(
            "line-clamp-2 text-[11.5px]",
            user.status === "disabled"
              ? "font-normal text-muted-foreground"
              : "font-medium text-foreground",
          )}
        >
          {user.roles.length === 0 ? "—" : mergedScopeLabel(user.roles)}
        </span>
      ),
    },
    {
      key: "department",
      header: "归属部门",
      width: "156px",
      render: (user) => (
        <span className="block truncate text-[11.5px] text-muted-foreground">{user.department.name}</span>
      ),
    },
    {
      key: "status",
      header: "状态",
      width: "78px",
      render: (user) => <StatusBadge status={user.status as StatusKind} />,
    },
    {
      key: "lastLogin",
      header: "最近登录",
      width: "110px",
      render: (user) => (
        <span className="text-[11px] whitespace-nowrap text-muted-foreground">
          {formatLastLogin(user.last_login_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "操作",
      width: "72px",
      align: "right",
      render: (user) => (
        <div className="flex items-center justify-end whitespace-nowrap">
          {permissions.update ? (
            <button
              type="button"
              onClick={() => onEdit(user)}
              className="rounded-[4px] px-1 py-1 text-[11.5px] font-semibold text-primary-text hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              编辑
            </button>
          ) : null}
          <RowMenu
            user={user}
            isSelf={user.id === currentUserId}
            permissions={permissions}
            onAction={onAction}
          />
        </div>
      ),
    },
  ];

  return (
    <DataTable
      ariaLabel="用户列表"
      columns={columns}
      rows={users}
      rowKey={(user) => user.id}
      empty={empty}
      rowClassName={(user) => (user.status === "disabled" ? "bg-surface-raised/60" : undefined)}
    />
  );
}

function RowMenu({
  user,
  isSelf,
  permissions,
  onAction,
}: {
  user: UserResponse;
  isSelf: boolean;
  permissions: UserPermissions;
  onAction: (action: RowAction, user: UserResponse) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const items = React.useMemo(() => {
    const next: Array<{ key: RowAction; label: string; danger: boolean }> = [];
    if (permissions.resetPassword) {
      next.push({ key: "reset-password", label: "重置密码", danger: false });
    }
    if (permissions.disable && !isSelf) {
      next.push({
        key: user.status === "active" ? "disable" : "enable",
        label: user.status === "active" ? "停用账号" : "启用账号",
        danger: user.status === "active",
      });
    }
    return next;
  }, [permissions.disable, permissions.resetPassword, user.status, isSelf]);

  React.useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (items.length === 0) return;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const next =
          activeIndex === -1
            ? event.key === "ArrowDown"
              ? 0
              : items.length - 1
            : (activeIndex + delta + items.length) % items.length;
        setActiveIndex(next);
        itemRefs.current[next]?.focus();
        return;
      }
      if (event.key === "Enter" && document.activeElement !== triggerRef.current) {
        const target = items[activeIndex];
        if (target) {
          event.preventDefault();
          setOpen(false);
          onAction(target.key, user);
        }
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, activeIndex, items, onAction, user]);

  if (items.length === 0) return null;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-label="更多操作"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
          setActiveIndex(-1);
        }}
        className="flex items-center justify-center rounded-[4px] p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
      >
        <MoreHorizontal aria-hidden="true" className="size-[15px]" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={`${user.name} 的更多操作`}
          className="absolute top-full right-0 z-30 mt-1 w-[148px] rounded-[8px] border border-border bg-card p-1 shadow-raised"
        >
          {items.map((item, index) => (
            <button
              key={item.key}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onAction(item.key, user);
              }}
              className={cn(
                "flex h-8 w-full items-center rounded-[6px] px-2 text-left text-xs hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none",
                item.danger ? "text-destructive" : "text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function UserTableEmpty({
  hasFilters,
  canCreate,
  onCreate,
  onClearFilters,
}: {
  hasFilters: boolean;
  canCreate: boolean;
  onCreate: () => void;
  onClearFilters: () => void;
}) {
  if (hasFilters) {
    return (
      <EmptyState
        title="没有符合条件的用户"
        description="尝试调整搜索关键词或筛选条件。"
        action={
          <button
            type="button"
            onClick={onClearFilters}
            className="text-xs font-semibold text-primary-text hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            清除筛选
          </button>
        }
      />
    );
  }

  return (
    <EmptyState
      title="暂无用户"
      description="创建第一个账号并分配角色与数据范围。"
      action={
        canCreate ? (
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex h-9 items-center rounded-[6px] bg-primary px-[14px] text-xs font-semibold text-primary-foreground hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            新建用户
          </button>
        ) : undefined
      }
    />
  );
}

/** 表格外层的范围文案，供导出与测试复用。 */
export function scopeSummary(user: UserResponse): string {
  return user.roles.length === 0 ? "未分配" : user.roles.map((role) => scopeLabel(role.data_scope)).join(" + ");
}
