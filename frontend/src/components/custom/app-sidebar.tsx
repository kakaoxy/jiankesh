"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Building2,
  ClipboardList,
  CreditCard,
  FileText,
  Landmark,
  LayoutGrid,
  LogOut,
  ShieldCheck,
  Store,
  Upload,
  UserRound,
  Users,
} from "lucide-react";

import { BrandMark } from "@/components/custom/brand-mark";
import { apiFetch } from "@/lib/api-client";
import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { useToast } from "@/components/custom/toast";
import { NAV_GROUPS, isNavActive, type NavIcon } from "@/lib/navigation";
import { useDismiss } from "@/lib/use-dismiss";
import { cn } from "@/lib/utils";

const iconMap: Record<NavIcon, React.ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean | "true" }>> = {
  dashboard: LayoutGrid,
  appointments: ClipboardList,
  orders: FileText,
  banks: Building2,
  merchants: Store,
  finance: CreditCard,
  "settlements-bank": Landmark,
  "settlements-employee": Users,
  reminders: Bell,
  imports: Upload,
  performance: BarChart3,
  users: Users,
  roles: ShieldCheck,
  audit: ClipboardList,
};

export type ShellUser = {
  name: string;
  roleLabel: string;
  dataScopeLabel: string;
  isAdmin: boolean;
};

export function AccountMenu({
  user,
  trigger,
  align = "left",
  direction = "up",
}: {
  user: ShellUser;
  trigger: React.ReactNode;
  align?: "left" | "right";
  direction?: "up" | "down";
}) {
  const [open, setOpen] = React.useState(false);
  const [confirmLogout, setConfirmLogout] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { toast } = useToast();
  const [loggingOut, setLoggingOut] = React.useState(false);

  useDismiss(containerRef, open, setOpen);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`账号菜单：${user.name}`}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center rounded-[8px] text-left focus-visible:outline-2 focus-visible:outline-focus-inverse"
      >
        {trigger}
      </button>
      {open ? (
        <div
          role="menu"
          className={cn(
            "absolute z-[60] w-44 overflow-hidden rounded-[8px] border border-border bg-card py-1 shadow-raised",
            direction === "up" ? "bottom-full mb-2" : "top-full mt-2",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-2 text-xs text-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none"
            onClick={() => {
              setOpen(false);
              router.push("/account");
            }}
          >
            <UserRound aria-hidden="true" className="size-3.5 text-muted-foreground" />
            个人信息
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-2 text-xs text-primary hover:bg-primary-soft focus-visible:bg-primary-soft focus-visible:outline-none"
            onClick={() => {
              setOpen(false);
              setConfirmLogout(true);
            }}
          >
            <LogOut aria-hidden="true" className="size-3.5" />
            退出登录
          </button>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmLogout}
        onOpenChange={setConfirmLogout}
        title="确认退出登录？"
        description="退出后需要重新登录才能继续使用系统。"
        confirmText="退出登录"
        onConfirm={async () => {
          if (loggingOut) return;
          setLoggingOut(true);
          try {
            await apiFetch("/auth/logout", { method: "POST", redirectOn401: false });
            router.replace("/login");
            router.refresh();
          } catch {
            toast({ title: "退出失败，请重试", variant: "error" });
          } finally {
            setLoggingOut(false);
          }
        }}
      />
    </div>
  );
}

export function Sidebar({ permissions, userCount, roleCount, reminderCount }: {
  permissions: string[];
  userCount?: number | null;
  roleCount?: number | null;
  reminderCount?: number | null;
}) {
  const pathname = usePathname();

  return (
    <aside className="app-sidebar">
      <div className="flex items-center gap-[10px] px-2 pt-1 pb-[18px]">
        <BrandMark size={34} />
        <span className="flex min-w-0 flex-col gap-[2px]">
          <span className="text-[13px] font-bold whitespace-nowrap text-white">间客权证</span>
          <span className="text-[12px] font-semibold tracking-[0.16em] text-white/42">内部作业平台</span>
        </span>
      </div>

      <nav className="app-nav-groups flex flex-col" aria-label="主导航">
        {NAV_GROUPS.map((group, groupIndex) => {
          const visibleItems = group.items.filter((item) => {
            const required = item.permissions ?? (item.permission ? [item.permission] : []);
            return required.every((key) => permissions.includes(key));
          });
          if (visibleItems.length === 0) return null;
          return (
            <React.Fragment key={group.label}>
              <p className={cn("app-nav-group-label", groupIndex > 0 && "mt-4")}>{group.label}</p>
              {visibleItems.map((item) => {
                const Icon = iconMap[item.icon];
                const badgeCount =
                  item.badge === "users"
                    ? userCount
                    : item.badge === "roles"
                      ? roleCount
                      : item.badge === "reminders"
                        ? reminderCount
                        : null;
                const showBadge =
                  item.badge === "reminders"
                    ? typeof badgeCount === "number" && badgeCount > 0
                    : badgeCount !== null &&
                      badgeCount !== undefined &&
                      (item.badge === "users" ||
                        (item.badge === "roles" && permissions.includes("system.role.view")));
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    aria-current={isNavActive(pathname, item.href) ? "page" : undefined}
                    className="app-nav-item"
                  >
                    <Icon aria-hidden="true" className="size-[15px]" strokeWidth={1.8} />
                    {item.label}
                    {showBadge && badgeCount !== null && badgeCount !== undefined ? (
                      <span className="ml-auto rounded-full bg-white/22 px-[7px] py-[2px] text-[12px] font-semibold text-white">
                        {badgeCount}
                      </span>
                    ) : null}
                  </a>
                );
              })}
            </React.Fragment>
          );
        })}
      </nav>
    </aside>
  );
}
