"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, ChevronDown, LogOut, UserRound } from "lucide-react";

import { BrandMark } from "@/components/custom/brand-mark";
import { AccountMenu } from "@/components/custom/app-sidebar";
import { useToast } from "@/components/custom/toast";
import { cn } from "@/lib/utils";

const SALES_NAV = [
  { label: "工作台", href: "/sales" },
  { label: "报单", href: "/sales/new" },
  { label: "我的订单", href: "/sales/orders" },
  { label: "我的门店", href: null },
  { label: "返佣与提成", href: null },
  { label: "消息", href: null },
] as const;

export function SalesShell({
  user,
  children,
}: {
  user: { name: string; roleLabel: string; storeName: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { toast } = useToast();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 h-16 border-b border-border bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex h-full w-full max-w-[1440px] items-center gap-5 px-5 sm:px-8">
          <Link href="/sales/orders" className="flex shrink-0 items-center gap-2.5 rounded-[6px] focus-visible:outline-2 focus-visible:outline-primary-focus">
            <BrandMark size={30} />
            <span className="leading-tight">
              <span className="block text-[13px] font-semibold tracking-[-0.01em] text-foreground">间客权证</span>
              <span className="block text-[8.5px] tracking-[0.14em] text-muted-foreground">销售工作台</span>
            </span>
          </Link>

          <nav aria-label="销售端导航" className="hidden h-full items-stretch gap-1 lg:flex">
            {SALES_NAV.map((item) => {
              if (!item.href) {
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => toast({ title: `${item.label}将在后续版本开放`, description: "当前演示聚焦报单、我的订单与业务确认。" })}
                    className="relative flex items-center px-3 text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
                  >
                    {item.label}
                  </button>
                );
              }
              const active =
                item.href === "/sales"
                  ? pathname === "/sales"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex items-center px-3 text-[11px] focus-visible:outline-2 focus-visible:outline-primary-focus",
                    active ? "font-semibold text-primary-text" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                  {active ? <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" /> : null}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              aria-label="消息通知"
              onClick={() => toast({ title: "3 条新消息", description: "2 笔业务确认待处理 · 1 笔放款到账。" })}
              className="relative flex size-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <Bell aria-hidden="true" className="size-4" />
              <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" />
            </button>
            <AccountMenu
              user={{ name: user.name, roleLabel: user.roleLabel, dataScopeLabel: "本人", isAdmin: false }}
              align="right"
              direction="down"
              trigger={
                <span className="flex items-center gap-2 rounded-[7px] px-1 py-1 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus">
                  <span className="flex size-7 items-center justify-center rounded-full bg-primary-soft text-[10px] font-semibold text-primary-text">
                    {user.name.slice(0, 1)}
                  </span>
                  <span className="hidden text-left sm:block">
                    <span className="block text-[10.5px] font-semibold leading-tight text-foreground">{user.name}</span>
                    <span className="block text-[8.5px] leading-tight text-muted-foreground">
                      {user.roleLabel} · {user.storeName}
                    </span>
                  </span>
                  <ChevronDown aria-hidden="true" className="size-3 text-muted-foreground" />
                </span>
              }
            />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1280px] px-5 py-6 sm:px-8">{children}</main>

      <footer className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-2 px-5 pb-8 text-[9px] text-muted-foreground sm:px-8">
        <p>间客权证 · 销售工作台（T# 演示数据，不含真实客户信息）</p>
        <p className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <UserRound aria-hidden="true" className="size-3" />
            {user.storeName}
          </span>
          <span className="inline-flex items-center gap-1">
            <LogOut aria-hidden="true" className="size-3" />
            退出请使用右上角账户菜单
          </span>
        </p>
      </footer>
    </div>
  );
}
