"use client";

import * as React from "react";
import { MoreHorizontal } from "lucide-react";

import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { cn } from "@/lib/utils";

export type RoleDetailActions = {
  canUpdate: boolean;
  canDelete: boolean;
  onEditInfo: () => void;
  onDelete: () => void;
};

export const ROLE_TABS = [
  { key: "permissions", label: "功能权限" },
  { key: "scope", label: "数据范围" },
  { key: "members", label: "成员" },
] as const;

export type RoleTabKey = (typeof ROLE_TABS)[number]["key"];

export function RoleDetailHeader({
  name,
  description,
  isBuiltin,
  memberCount,
  updatedAt,
  updatedByName,
  activeTab,
  actions,
  onTabChange,
}: {
  name: string;
  description: string | null;
  isBuiltin: boolean;
  memberCount: number;
  updatedAt: string;
  updatedByName: string | null;
  activeTab: RoleTabKey;
  actions: RoleDetailActions;
  onTabChange: (tab: RoleTabKey) => void;
}) {
  return (
    <div className="px-5 pt-[18px]">
      <div className="flex items-start justify-between gap-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-[9px]">
            <h2 className="m-0 text-[19px] leading-[1.3] font-bold tracking-[-0.015em] text-foreground">
              {name}
            </h2>
            <span className="rounded-full border border-border px-2 py-[2px] text-[9.5px] font-semibold text-muted-foreground">
              可编辑
            </span>
            <span className="rounded-full bg-status-development px-2 py-[3px] text-[9.5px] font-semibold text-status-development-foreground">
              {memberCount} 名成员
            </span>
            {isBuiltin ? (
              <span className="rounded-full border border-border px-2 py-[2px] text-[9.5px] font-semibold text-muted-foreground">
                内置
              </span>
            ) : null}
          </div>
          <p className="mt-[7px] mb-0 max-w-[560px] text-[11.5px] leading-[1.6] text-muted-foreground">
            {description ?? "暂无描述"}
          </p>
          <p className="mt-[6px] mb-0 text-[10px] text-text-faint">
            最近更新 {formatUpdatedAt(updatedAt)}
            {updatedByName ? ` · 操作人 ${updatedByName}` : ""}
          </p>
        </div>
        <RoleMenu name={name} actions={actions} />
      </div>

      <div className="mt-4 flex items-center gap-6 border-b border-divider-soft">
        {ROLE_TABS.map((tab) => {
          const active = tab.key === activeTab;
          return (
            <button
              key={tab.key}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onTabChange(tab.key)}
              className={cn(
                "-mb-px border-b-2 px-px pb-[10px] text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                active
                  ? "border-primary font-bold text-foreground"
                  : "border-transparent font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
              {tab.key === "members" ? (
                <span className="ml-1 text-[10px] font-normal text-text-faint">{memberCount}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RoleMenu({ name, actions }: { name: string; actions: RoleDetailActions }) {
  const [open, setOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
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

  const items = [
    actions.canUpdate ? { key: "edit" as const, label: "编辑角色信息" } : null,
    actions.canDelete ? { key: "delete" as const, label: "删除角色" } : null,
  ].filter((item): item is { key: "edit" | "delete"; label: string } => item !== null);

  if (items.length === 0) return null;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-label="更多角色操作"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex size-[30px] items-center justify-center rounded-[6px] border border-border bg-card text-muted-foreground hover:border-border-hover hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
      >
        <MoreHorizontal aria-hidden="true" className="size-[15px]" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="角色操作"
          className="absolute top-full right-0 z-30 mt-1 w-[148px] rounded-[8px] border border-border bg-card p-1 shadow-raised"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                if (item.key === "edit") actions.onEditInfo();
                else setConfirmDelete(true);
              }}
              className={cn(
                "flex h-8 w-full items-center rounded-[6px] px-2 text-left text-xs hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none",
                item.key === "delete" ? "text-destructive" : "text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="删除角色"
        description={`删除后该角色的权限配置将无法恢复，且不能有成员。确认删除「${name}」？`}
        confirmText="删除角色"
        destructive
        onConfirm={actions.onDelete}
      />
    </div>
  );
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const hour = pick("hour") === "24" ? "00" : pick("hour");
  return `${pick("year")}-${pick("month")}-${pick("day")} ${hour}:${pick("minute")}`;
}
