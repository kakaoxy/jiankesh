"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Eye, EyeOff, Loader2, Lock, ShieldCheck, UserRound } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { ForcePasswordDialog } from "@/app/(auth)/login/force-password-dialog";
import { ActionButton } from "@/components/custom/action-button";
import { BrandMark } from "@/components/custom/brand-mark";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { ApiError, apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { components } from "@/types/api";

type LoginResponse = components["schemas"]["LoginResponse"];

const loginSchema = z.object({
  account: z.string().trim().min(1, "请输入登录账号").max(64, "账号长度不能超过 64 位"),
  password: z.string().min(1, "请输入密码").max(128, "密码长度不能超过 128 位"),
  remember: z.boolean(),
});

type LoginValues = z.infer<typeof loginSchema>;

export function LoginForm({
  returnTo,
  expired,
  pendingPasswordChange = false,
}: {
  returnTo: string;
  expired: boolean;
  pendingPasswordChange?: boolean;
}) {
  const router = useRouter();
  const [health, setHealth] = React.useState<"checking" | "ok" | "error">("checking");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [showPassword, setShowPassword] = React.useState(false);
  const [pendingUser, setPendingUser] = React.useState<LoginResponse | null>(null);
  const [submittedPassword, setSubmittedPassword] = React.useState("");
  const [forgotOpen, setForgotOpen] = React.useState(false);
  // 认证失败后需聚焦密码框；提交中输入框为 disabled，focus() 会被丢弃，
  // 因此等 isSubmitting 落回 false（输入框重新可用）后再聚焦。
  const [focusPasswordPending, setFocusPasswordPending] = React.useState(false);

  const {
    register,
    handleSubmit,
    setFocus,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { account: "", password: "", remember: false },
  });


  React.useEffect(() => {
    if (isSubmitting || !focusPasswordPending) return;
    const timer = window.setTimeout(() => {
      setFocusPasswordPending(false);
      setFocus("password");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isSubmitting, focusPasswordPending, setFocus]);

  React.useEffect(() => {
    let cancelled = false;
    apiFetch<components["schemas"]["HealthResponse"]>("/health", { redirectOn401: false })
      .then(() => {
        if (!cancelled) setHealth("ok");
      })
      .catch(() => {
        if (!cancelled) setHealth("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(values: LoginValues) {
    setFormError(null);
    try {
      const result = await apiFetch<LoginResponse>("/auth/login", {
        method: "POST",
        body: { account: values.account.trim(), password: values.password, remember: values.remember },
        redirectOn401: false,
      });
      if (result.must_change_password) {
        setSubmittedPassword(values.password);
        setPendingUser(result);
        return;
      }
      router.replace(returnTo);
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 42301 || error.status === 423) {
          setFormError("尝试次数过多，请 5 分钟后重试");
        } else if (error.code === 42901 || error.status === 429) {
          setFormError("请求过于频繁，请稍后重试");
        } else if (error.status === 401) {
          setFormError("账号或密码错误");
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError("网络异常，请稍后重试");
      }
      setSubmittedPassword("");
      // 认证失败后清空密码并聚焦，账号保留以便重试。
      resetField("password");
      setFocusPasswordPending(true);
    }
  }

  return (
    <>
      <div className="w-[min(400px,100%)] rounded-[10px] bg-card p-8 shadow-dialog">
        <div className="flex items-center justify-between">
          <BrandMark size={36} />
          <span
            className="inline-flex items-center gap-[6px] rounded-full border border-border px-[10px] py-[4px] text-[10px] font-semibold text-muted-foreground"
            aria-live="polite"
          >
            <span
              className={cn(
                "size-[5px] rounded-full",
                health === "ok" ? "bg-success" : health === "error" ? "bg-destructive" : "bg-text-faint",
              )}
            />
            {health === "ok" ? "系统正常" : health === "error" ? "服务异常" : "检测中"}
          </span>
        </div>

        <h2 className="mt-5 mb-0 text-[25px] leading-[1.3] font-bold tracking-[-0.02em]">登录工作台</h2>
        <p className="mt-[6px] mb-0 text-[12.5px] leading-[1.6] text-muted-foreground">
          使用管理员分配的账号进入按揭作业台。
        </p>

        {pendingPasswordChange ? (
          <div
            role="alert"
            className="mt-4 rounded-[6px] border border-primary-border bg-primary-soft px-3 py-[9px] text-xs text-primary-text"
          >
            首次登录需修改初始密码后才能进入工作台
          </div>
        ) : null}
        {expired ? (
          <div
            role="alert"
            className="mt-4 rounded-[6px] border border-primary-border bg-primary-soft px-3 py-[9px] text-xs text-primary-text"
          >
            登录已过期，请重新登录
          </div>
        ) : null}
        {formError ? (
          <div role="alert" className="mt-4 text-[12px] leading-[1.5] text-destructive">
            {formError}
          </div>
        ) : null}

        <form className="mt-[26px] flex flex-col gap-4" onSubmit={handleSubmit(onSubmit)} noValidate>
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="login-account" className="text-xs font-semibold text-foreground">
              登录账号
            </label>
            <div
              className={cn(
                "flex h-11 items-center gap-[9px] rounded-[6px] border border-input bg-card px-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/12",
                errors.account && "border-destructive",
              )}
            >
              <UserRound aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
              <input
                id="login-account"
                type="text"
                autoComplete="username"
                placeholder="请输入账号或手机号"
                aria-required="true"
                aria-invalid={errors.account ? true : undefined}
                aria-describedby={errors.account ? "login-account-error" : undefined}
                disabled={isSubmitting}
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] text-foreground outline-none placeholder:text-text-faint disabled:cursor-not-allowed disabled:text-muted-foreground"
                {...register("account")}
              />
            </div>
            {errors.account ? (
              <p id="login-account-error" className="m-0 text-[11px] text-destructive">
                {errors.account.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-[7px]">
            <label htmlFor="login-password" className="text-xs font-semibold text-foreground">
              密码
            </label>
            <div
              className={cn(
                "flex h-11 items-center gap-[9px] rounded-[6px] border border-input bg-card px-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/12",
                errors.password && "border-destructive",
              )}
            >
              <Lock aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="请输入登录密码"
                aria-required="true"
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={errors.password ? "login-password-error" : undefined}
                disabled={isSubmitting}
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] text-foreground outline-none placeholder:text-text-faint disabled:cursor-not-allowed disabled:text-muted-foreground"
                {...register("password")}
              />
              <button
                type="button"
                aria-label={showPassword ? "隐藏密码" : "显示密码"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
                className="flex size-6 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                {showPassword ? (
                  <EyeOff aria-hidden="true" className="size-4" strokeWidth={1.8} />
                ) : (
                  <Eye aria-hidden="true" className="size-4" strokeWidth={1.8} />
                )}
              </button>
            </div>
            {errors.password ? (
              <p id="login-password-error" className="m-0 text-[11px] text-destructive">
                {errors.password.message}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-between">
            <label htmlFor="login-remember" className="inline-flex cursor-pointer items-center gap-[7px] text-xs">
              <input
                id="login-remember"
                type="checkbox"
                disabled={isSubmitting}
                className="size-[14px] accent-primary disabled:cursor-not-allowed"
                {...register("remember")}
              />
              记住此设备
            </label>
            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              className="text-xs font-semibold text-primary-text hover:text-primary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              忘记密码？
            </button>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-primary text-sm font-semibold tracking-[0.02em] text-white transition-colors hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 aria-hidden="true" className="size-[15px] animate-spin" />
                登录中…
              </>
            ) : (
              <>
                登录
                <ArrowRight aria-hidden="true" className="size-[15px]" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 flex items-start gap-2 border-t border-divider-users pt-4">
          <ShieldCheck aria-hidden="true" className="mt-[1px] size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.8} />
          <p className="m-0 text-[11px] leading-[1.6] text-muted-foreground">
            账号由管理员统一开通，所有操作将记录审计日志。首次登录请联系系统管理员。
          </p>
        </div>
      </div>

      <OverlayPanel
        open={forgotOpen}
        onOpenChange={setForgotOpen}
        title="忘记密码"
        description="请联系系统管理员重置密码。"
        footer={
          <ActionButton onClick={() => setForgotOpen(false)}>知道了</ActionButton>
        }
      >
        <p className="m-0 text-[12.5px] leading-[1.6] text-muted-foreground">
          为保障账号安全，系统不提供自助找回密码。请联系系统管理员核验身份后重置。
        </p>
      </OverlayPanel>

      <ForcePasswordDialog
        open={pendingUser !== null}
        currentPassword={submittedPassword}
        account={pendingUser?.user.account ?? ""}
        returnTo={returnTo}
        onSuccess={() => {
          setPendingUser(null);
        }}
      />
    </>
  );
}
