"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Bell, FilePenLine, Search } from "lucide-react";

import { AccountMenu, type ShellUser } from "@/components/custom/app-sidebar";
import { useContractToolShell } from "@/components/custom/contract-tool/contract-tool-provider";
import { getBreadcrumb } from "@/lib/navigation";

function todayLabel(): string {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).formatToParts(new Date());
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}年${pick("month")}月${pick("day")}日 · ${pick("weekday")}`;
}

export function AppHeader({
  user,
  hasContractToolAccess,
  reminderBell,
}: {
  user: ShellUser;
  /** 063：合同工具仅管理员与签约员角色可用；无权限时不渲染入口。 */
  hasContractToolAccess: boolean;
  /** 财务/管理员的到期提醒铃铛（服务端 Slot）；缺省时渲染非财务的静态通知按钮。 */
  reminderBell?: ReactNode;
}) {
  const pathname = usePathname();
  const breadcrumb = getBreadcrumb(pathname);
  const { openContractTool } = useContractToolShell();
  const bellClass =
    "relative flex size-[34px] items-center justify-center rounded-[8px] border border-white/14 bg-white/8 text-white/80 hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-focus-inverse";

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
            placeholder="搜索订单号、客户、机构"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs text-white outline-none placeholder:text-white/55"
          />
          <span className="app-search-kbd rounded-[4px] border border-white/18 px-[5px] py-[1px] text-[12px] text-white/45">⌘K</span>
        </div>
        {hasContractToolAccess ? (
          <button
            type="button"
            aria-label="合同工具"
            title="合同工具"
            onClick={openContractTool}
            className="inline-flex h-[34px] shrink-0 items-center gap-[6px] rounded-[8px] border border-white/14 bg-white/8 px-[11px] text-[13px] leading-[18px] font-semibold whitespace-nowrap text-white transition-colors duration-150 hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-inverse"
          >
            <FilePenLine aria-hidden="true" className="size-[15px] shrink-0" strokeWidth={1.75} />
            <span className="hidden sm:inline">合同工具</span>
          </button>
        ) : null}
        <span className="hidden text-[12px] whitespace-nowrap text-white/62 xl:inline">
          {todayLabel()}
        </span>
        {reminderBell ?? (
          <button type="button" aria-label="通知" className={bellClass}>
            <Bell aria-hidden="true" className="size-[15px]" strokeWidth={1.8} />
            <span className="absolute top-2 right-2 size-[5px] rounded-full bg-primary" />
          </button>
        )}
        <span className="h-5 w-px bg-white/14" />
        <AccountMenu
          user={user}
          align="right"
          direction="down"
          trigger={
            <>
              <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-primary-warm text-[13px] font-bold text-foreground">
                {user.name.slice(0, 1)}
              </span>
              <span className="ml-2 hidden min-w-0 flex-col text-left leading-none lg:flex">
                <b className="truncate text-[13px] leading-[17px] font-semibold text-white">
                  {user.name}
                </b>
                <span className="mt-[2px] truncate text-[12px] leading-4 text-white/55">
                  {user.roleLabel}
                </span>
              </span>
            </>
          }
        />
      </div>
    </header>
  );
}
