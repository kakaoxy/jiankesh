import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Clock, KeyRound, Lock } from "lucide-react";

import { ChangePasswordDialog } from "@/components/custom/account/change-password-dialog";
import { ChangePhoneDialog } from "@/components/custom/account/change-phone-dialog";
import { PageHeader } from "@/components/custom/page-header";
import { DATA_SCOPE_LABELS } from "@/lib/data-scope";
import { formatDateTime } from "@/lib/format";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "个人信息" };
export const instant = false;

export default async function AccountPage() {
  const session = await getCurrentUser();
  if (!session) redirect("/login");

  const { user, last_login_at: lastLoginAt } = session;
  const dataScope = user.effective_scopes.map((scope) => DATA_SCOPE_LABELS[scope] ?? scope).join("、") || "本人";
  const primaryRole = user.roles[0]?.name ?? "未分配角色";
  const recentLogin = lastLoginAt ? formatDateTime(lastLoginAt) : "未登录";

  return (
    <>
      <PageHeader
        eyebrow="ACCOUNT / PROFILE"
        title="个人信息"
        description="查看账号资料，维护联系手机号与登录密码。姓名、部门与角色由管理员统一维护。"
      />

      <section
        aria-label="账号概览"
        className="mt-5 overflow-hidden rounded-[12px] border border-border bg-card shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
      >
        <div className="flex flex-col gap-5 px-[22px] pt-5 pb-[18px] min-[960px]:flex-row min-[960px]:items-start min-[960px]:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span
              aria-hidden="true"
              className="relative flex size-[58px] shrink-0 items-center justify-center rounded-full bg-primary-warm text-xl font-bold text-primary-text"
            >
              {user.name.slice(0, 1)}
              <span className="absolute -right-0 -bottom-0 size-[13px] rounded-full border-[3px] border-card bg-success" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[21px] leading-[1.3] font-bold tracking-[-0.02em] text-foreground">
                  {user.name}
                </h2>
                <span className="inline-flex h-[22px] items-center rounded-full bg-primary-soft-strong px-2 text-[10.5px] font-semibold text-primary-text">
                  {primaryRole}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs tracking-[0.01em] text-muted-foreground">{user.account}</p>
            </div>
          </div>

          <span className="inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full bg-status-production px-2.5 text-[10.5px] font-semibold text-status-production-foreground">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-status-production-foreground" />
            已启用
          </span>
        </div>

        <dl className="grid grid-cols-1 border-t border-divider-users min-[960px]:grid-cols-3">
          <div className="px-[22px] py-3 min-[960px]:border-l min-[960px]:border-divider-users min-[960px]:first:border-l-0">
            <dt className="text-[10px] font-semibold tracking-[0.06em] text-text-faint">所属部门</dt>
            <dd className="mt-0.5 text-xs font-medium text-foreground">{user.department.name || "未分配"}</dd>
          </div>
          <div className="border-t border-divider-users px-[22px] py-3 min-[960px]:border-t-0 min-[960px]:border-l">
            <dt className="text-[10px] font-semibold tracking-[0.06em] text-text-faint">数据范围</dt>
            <dd className="mt-0.5 text-xs font-medium text-foreground">{dataScope}</dd>
          </div>
          <div className="border-t border-divider-users px-[22px] py-3 min-[960px]:border-t-0 min-[960px]:border-l">
            <dt className="text-[10px] font-semibold tracking-[0.06em] text-text-faint">最近登录</dt>
            <dd className="mt-0.5 font-mono text-[11px] text-foreground">{recentLogin}</dd>
          </div>
        </dl>
      </section>

      <div className="mt-4 grid grid-cols-1 gap-4 min-[960px]:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
        <section
          aria-labelledby="basic-info-title"
          className="rounded-[12px] border border-border bg-card px-[22px] py-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="basic-info-title" className="text-sm font-bold text-foreground">
                基本信息
              </h2>
              <p className="mt-1 text-[11px] text-muted-foreground">用于账号识别与业务联系。</p>
            </div>
            <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-border bg-background px-2 text-[10px] font-medium text-muted-foreground">
              <Lock aria-hidden="true" className="size-2.5" />
              资料受保护
            </span>
          </div>

          <dl className="mt-3">
            <InfoRow label="姓名" locked>
              {user.name}
            </InfoRow>
            <InfoRow label="登录账号" locked>
              <span className="font-mono">{user.account}</span>
            </InfoRow>
            <InfoRow label="所属部门" locked>
              {user.department.name || "未分配"}
            </InfoRow>
            <div className="grid grid-cols-[104px_minmax(0,1fr)] items-start gap-3.5 border-t border-divider-users py-[13px]">
              <dt className="pt-1 text-xs text-muted-foreground">联系手机号</dt>
              <dd className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium tracking-[0.02em] text-foreground">
                    {user.phone_masked}
                  </span>
                  <ChangePhoneDialog currentPhone={user.phone_masked} />
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">修改需重复输入两次，无需短信验证。</p>
              </dd>
            </div>
          </dl>

          <div className="mt-4 flex items-start gap-2 rounded-[8px] border border-divider-users bg-background px-3 py-2.5 text-[11px] leading-[1.6] text-muted-foreground">
            <Lock aria-hidden="true" className="mt-[1px] size-3.5 shrink-0" />
            姓名、登录账号与部门由管理员统一维护；如需变更，请联系系统管理员。
          </div>
        </section>

        <section
          aria-labelledby="security-title"
          className="rounded-[12px] border border-border bg-card px-[22px] py-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
        >
          <h2 id="security-title" className="text-sm font-bold text-foreground">
            登录与安全
          </h2>
          <p className="mt-1 text-[11px] text-muted-foreground">维护登录密码，查看最近登录。</p>

          <div className="mt-4 rounded-[10px] border border-border bg-background p-3.5">
            <div className="flex items-start gap-2.5">
              <span className="flex size-[34px] shrink-0 items-center justify-center rounded-[9px] bg-primary-soft text-primary-text">
                <KeyRound aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">登录密码</p>
                <p className="mt-0.5 text-[11px] leading-[1.6] text-muted-foreground">
                  建议每 90 天更新一次，避免与其他系统共用。
                </p>
              </div>
            </div>
            <ChangePasswordDialog account={user.account} />
          </div>

          <div className="mt-4">
            <p className="text-[11px] font-semibold text-foreground">密码要求</p>
            <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground min-[640px]:grid-cols-2">
              <li>8–32 位</li>
              <li>大写、小写、数字、符号至少 3 类</li>
              <li>不含连续 3 位相同字符</li>
              <li>与登录账号不同</li>
            </ul>
          </div>

          <div className="mt-4 border-t border-divider-users pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Clock aria-hidden="true" className="size-3.5 text-muted-foreground" />
                最近登录
              </span>
              <span className="font-mono text-[11px] text-foreground">{recentLogin}</span>
            </div>
            <p className="mt-1 text-[11px] leading-[1.6] text-muted-foreground">
              如非本人操作，请立即修改密码并联系系统管理员。
            </p>
          </div>
        </section>
      </div>
    </>
  );
}

function InfoRow({
  label,
  locked = false,
  children,
}: {
  label: string;
  locked?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-3.5 border-t border-divider-users py-[13px] first:border-t-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
        <span className="truncate">{children}</span>
        {locked ? (
          <>
            <Lock aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
            <span className="sr-only">不可修改</span>
          </>
        ) : null}
      </dd>
    </div>
  );
}
