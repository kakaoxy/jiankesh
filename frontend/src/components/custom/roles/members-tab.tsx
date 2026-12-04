"use client";

import * as React from "react";
import { MoreHorizontal } from "lucide-react";

import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { DataPagination } from "@/components/custom/data-pagination";
import { DataTable, type DataColumn } from "@/components/custom/data-table";
import { EmptyState } from "@/components/custom/empty-state";
import { StatusBadge } from "@/components/custom/status-badge";
import { UserAvatar } from "@/components/custom/user-avatar";
import { ApiError } from "@/lib/api-client";
import { removeRoleMember, type RoleMember } from "@/lib/api/roles";
import { formatLastLogin } from "@/lib/format";
import { cn } from "@/lib/utils";

export function MembersTab({
  roleId,
  roleName,
  members,
  total,
  page,
  pageSize,
  canRemove,
  currentUserId,
  onRemoved,
  onFailed,
  onPageChange,
}: {
  roleId: number;
  roleName: string;
  members: RoleMember[];
  total: number;
  page: number;
  pageSize: number;
  canRemove: boolean;
  currentUserId: number;
  onRemoved: () => void;
  onFailed: (message: string) => void;
  onPageChange: (page: number) => void;
}) {
  const [target, setTarget] = React.useState<RoleMember | null>(null);
  const [pending, setPending] = React.useState(false);

  const columns: DataColumn<RoleMember>[] = [
    {
      key: "name",
      header: "姓名",
      width: "26%",
      render: (member) => (
        <div className="flex items-center gap-2">
          <UserAvatar name={member.name} size={24} tone="auto" />
          <span className="truncate text-xs font-semibold text-foreground">{member.name}</span>
        </div>
      ),
    },
    {
      key: "phone",
      header: "手机号",
      width: "18%",
      render: (member) => (
        <span className="text-xs text-muted-foreground">{member.phone_masked}</span>
      ),
    },
    {
      key: "department",
      header: "归属部门",
      width: "20%",
      render: (member) => (
        <span className="text-xs text-muted-foreground">{member.department.name}</span>
      ),
    },
    {
      key: "status",
      header: "状态",
      width: "12%",
      render: (member) => (
        <StatusBadge
          status={
            member.status === "active" ? "active" : member.status === "pending" ? "pending" : "disabled"
          }
        />
      ),
    },
    {
      key: "last_login",
      header: "最近登录",
      width: "16%",
      render: (member) => (
        <span className="text-xs text-muted-foreground">
          {formatLastLogin(member.last_login_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "操作",
      width: "8%",
      align: "right",
      // 自己的成员行隐藏移除入口（后端 42201 拒绝移除自己）。
      render: (member) =>
        canRemove && member.id !== currentUserId ? (
          <RowMenu onRemove={() => setTarget(member)} name={member.name} />
        ) : null,
    },
  ];

  async function handleRemove() {
    if (!target) return;
    setPending(true);
    try {
      await removeRoleMember(roleId, target.id);
      onRemoved();
      // 当前页移除后为空且不是第一页时回退上一页（§3.8）；同页靠 onRemoved 刷新，避免双刷。
      if (members.length === 1 && page > 1) onPageChange(page - 1);
    } catch (error) {
      onFailed(
        error instanceof ApiError && error.code === 42201
          ? "不能移除自己的角色"
          : error instanceof ApiError && error.code === 40905
            ? "系统至少保留一名启用状态的管理员"
            : "移除失败，请重试",
      );
    } finally {
      setPending(false);
      setTarget(null);
    }
  }

  if (total === 0) {
    return (
      <EmptyState title="该角色暂无成员" description="成员通过用户管理分配角色后出现在这里。" />
    );
  }

  return (
    <div className={cn(pending && "pointer-events-none opacity-60")}>
      <DataTable
        ariaLabel={`${roleName} 的成员`}
        columns={columns}
        rows={members}
        minWidth={720}
        rowKey={(member) => member.id}
      />
      <DataPagination
        page={page}
        pageSize={pageSize}
        total={total}
        visibleCount={members.length}
        onNavigate={onPageChange}
      />
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
        title="移除成员"
        description={`将从「${roleName}」移除 ${target?.name ?? ""}，不影响其其他角色。确认移除？`}
        confirmText="移除"
        destructive
        onConfirm={handleRemove}
      />
    </div>
  );
}

function RowMenu({ onRemove, name }: { onRemove: () => void; name: string }) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative ml-auto inline-flex">
      <button
        type="button"
        aria-label={`${name} 的更多操作`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center justify-center rounded-[4px] p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
      >
        <MoreHorizontal aria-hidden="true" className="size-[15px]" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={`${name} 的成员操作`}
          className="absolute top-full right-0 z-30 mt-1 w-[132px] rounded-[8px] border border-border bg-card p-1 shadow-raised"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
            className="flex h-8 w-full items-center rounded-[6px] px-2 text-left text-xs text-destructive hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none"
          >
            移除成员
          </button>
        </div>
      ) : null}
    </div>
  );
}
