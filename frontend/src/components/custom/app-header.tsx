"use client";

import { usePathname } from "next/navigation";
import { Bell, Search } from "lucide-react";

import { AccountMenu, type ShellUser } from "@/components/custom/app-sidebar";
import { getBreadcrumb } from "@/lib/navigation";

export function AppHeader({ user }: { user: ShellUser }) {
  const pathname = usePathname();
  const breadcrumb = getBreadcrumb(pathname);

  return (
    <header className="app-header">
      <div className="app-breadcrumb flex items-center gap-[10px] text-xs text-white/48">
        <span className="app-breadcrumb-parent">{breadcrumb.parent}</span>
        <span className="app-breadcrumb-sep text-white/24">/</span>
        <span className="font-semibold text-white">{breadcrumb.current}</span>
        {user.isAdmin ? (
          <span className="ml-[6px] rounded-full border border-white/18 px-2 py-[2px] text-[12px] font-semibold tracking-[0.08em] text-white/55">
            ADMIN
          </span>
        ) : null}
      </div>
      <div className="app-header-actions flex items-center gap-[10px]">
        <div className="app-global-search flex h-[34px] w-[280px] items-center gap-2 rounded-[6px] border border-white/14 bg-white/10 px-[10px] focus-within:border-focus-inverse focus-within:ring-2 focus-within:ring-focus-inverse/30">
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-white/55" strokeWidth={1.9} />
          <input
            type="search"
            aria-label="全局搜索"
            placeholder="搜索订单、客户、用户"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs text-white outline-none placeholder:text-white/55"
          />
          <span className="app-search-kbd rounded-[4px] border border-white/18 px-[5px] py-[1px] text-[12px] text-white/45">⌘K</span>
        </div>
        <button
          type="button"
          aria-label="通知"
          className="relative flex size-[34px] items-center justify-center rounded-[8px] border border-white/14 bg-white/8 text-white/80 hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-focus-inverse"
        >
          <Bell aria-hidden="true" className="size-[15px]" strokeWidth={1.8} />
          <span className="absolute top-2 right-2 size-[5px] rounded-full bg-primary" />
        </button>
        <span className="h-5 w-px bg-white/14" />
        <AccountMenu
          user={user}
          align="right"
          direction="down"
          trigger={
            <span className="flex size-[30px] items-center justify-center rounded-full bg-primary-warm text-[13px] font-bold text-foreground">
              {user.name.slice(0, 1)}
            </span>
          }
        />
      </div>
    </header>
  );
}
