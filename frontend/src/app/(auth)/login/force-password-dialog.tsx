"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { useToast } from "@/components/custom/toast";
import { ApiError, apiFetch } from "@/lib/api-client";
import {
  PASSWORD_MAX_BYTES,
  passwordByteLength,
  passwordCharLength,
  passwordClassCount,
} from "@/lib/validation/user";
import { cn } from "@/lib/utils";

function createPasswordSchema(account: string, currentPassword: string) {
  return z
    .object({
      newPassword: z.string().min(1, "请输入新密码"),
      confirmPassword: z.string().min(1, "请再次输入新密码"),
    })
    .superRefine((values, ctx) => {
      const password = values.newPassword;
      const categories = passwordClassCount(password);
      if (passwordCharLength(password) < 8 || passwordCharLength(password) > 32 || categories < 3) {
        ctx.addIssue({
          code: "custom",
          path: ["newPassword"],
          message: "密码需 8–32 位且包含至少 3 类字符，不能与账号相同或含连续重复字符",
        });
      } else if (currentPassword && password === currentPassword) {
        ctx.addIssue({
          code: "custom",
          path: ["newPassword"],
          message: "新密码不能与当前密码相同",
        });
      } else if (account && password.toLowerCase() === account.trim().toLowerCase()) {
        ctx.addIssue({
          code: "custom",
          path: ["newPassword"],
          message: "新密码不能与登录账号相同",
        });
      } else if (passwordByteLength(password) > PASSWORD_MAX_BYTES) {
        ctx.addIssue({
          code: "custom",
          path: ["newPassword"],
          message: `密码 UTF-8 编码后不能超过 ${PASSWORD_MAX_BYTES} 字节`,
        });
      } else if (/(.)\1\1/.test(password)) {
        ctx.addIssue({
          code: "custom",
          path: ["newPassword"],
          message: "密码不能包含连续 3 位相同字符",
        });
      }
      if (values.confirmPassword && values.newPassword !== values.confirmPassword) {
        ctx.addIssue({ code: "custom", path: ["confirmPassword"], message: "两次输入的新密码不一致" });
      }
    });
}

type PasswordValues = z.infer<ReturnType<typeof createPasswordSchema>>;

export function ForcePasswordDialog({
  open,
  currentPassword,
  account,
  returnTo,
  onSuccess,
}: {
  open: boolean;
  currentPassword: string;
  account: string;
  returnTo: string;
  onSuccess: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [showNew, setShowNew] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const passwordSchema = React.useMemo(
    () => createPasswordSchema(account, currentPassword),
    [account, currentPassword],
  );

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  });

  const newPassword = useWatch({ control, name: "newPassword" });
  const rules = React.useMemo(() => {
    const categories = passwordClassCount(newPassword);
    return [
      { label: "8–32 位", passed: passwordCharLength(newPassword) >= 8 && passwordCharLength(newPassword) <= 32 },
      { label: "大写/小写/数字/符号中至少 3 类", passed: categories >= 3 },
      { label: "不含连续 3 位相同字符", passed: newPassword.length > 0 && !/(.)\1\1/.test(newPassword) },
      {
        label: "与当前密码不同",
        passed: newPassword.length > 0 && newPassword !== currentPassword,
      },
      {
        label: "与登录账号不同（不区分大小写）",
        passed: newPassword.length > 0 && newPassword.toLowerCase() !== account.trim().toLowerCase(),
      },
      {
        label: `UTF-8 编码后不超过 ${PASSWORD_MAX_BYTES} 字节`,
        passed: newPassword.length > 0 && passwordByteLength(newPassword) <= PASSWORD_MAX_BYTES,
      },
    ];
  }, [newPassword, account, currentPassword]);

  async function onSubmit(values: PasswordValues) {
    setFormError(null);
    try {
      await apiFetch<{ ok: boolean; must_change_password: boolean }>("/auth/change-password", {
        method: "POST",
        body: { current_password: currentPassword, new_password: values.newPassword },
        redirectOn401: false,
      });
      toast({ title: "密码已修改", variant: "success" });
      reset();
      onSuccess();
      router.replace(returnTo);
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          setFormError("登录已过期，请重新登录");
          router.replace(`/login?returnTo=${encodeURIComponent(returnTo)}&reason=expired`);
          return;
        }
        const fieldMessage = error.fieldErrors?.new_password ?? error.fieldErrors?.newPassword;
        setFormError(fieldMessage ?? error.message);
      } else {
        setFormError("网络异常，请稍后重试");
      }
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={() => undefined}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-[rgba(20,16,12,0.45)] backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          aria-modal="true"
          aria-labelledby="force-password-title"

          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed top-1/2 left-1/2 z-[70] w-[min(400px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[12px] bg-card p-7 shadow-dialog focus:outline-none"
        >
          <DialogPrimitive.Title
            id="force-password-title"
            className="m-0 text-[18px] leading-[1.3] font-bold text-foreground"
          >
            首次登录，请修改密码
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-[6px] mb-0 text-[13px] leading-[1.6] text-muted-foreground">
            为保障账号安全，请设置新密码后继续使用。
          </DialogPrimitive.Description>

          {formError ? (
            <p role="alert" className="mt-3 mb-0 text-[13px] leading-[1.5] text-destructive">
              {formError}
            </p>
          ) : null}

          <form className="mt-5 flex flex-col gap-4" onSubmit={handleSubmit(onSubmit)} noValidate>
            <div className="flex flex-col gap-[7px]">
              <label htmlFor="force-new-password" className="text-xs font-semibold">
                新密码
              </label>
              <div
                className={cn(
                  "flex h-11 items-center gap-[9px] rounded-[6px] border border-input bg-card px-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/12",
                  errors.newPassword && "border-destructive",
                )}
              >
                <input
                  id="force-new-password"
                  type={showNew ? "text" : "password"}
                  autoComplete="new-password"
                  aria-invalid={errors.newPassword ? true : undefined}
                  aria-describedby={errors.newPassword ? "force-new-password-error" : "force-password-rules"}
                  disabled={isSubmitting}
                  className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[14px] outline-none disabled:cursor-not-allowed disabled:text-muted-foreground"
                  {...register("newPassword")}
                />
                <button
                  type="button"
                  aria-label={showNew ? "隐藏密码" : "显示密码"}
                  aria-pressed={showNew}
                  onClick={() => setShowNew((value) => !value)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {showNew ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
                </button>
              </div>
              {errors.newPassword ? (
                <p id="force-new-password-error" className="m-0 text-[13px] text-destructive">
                  {errors.newPassword.message}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-[7px]">
              <label htmlFor="force-confirm-password" className="text-xs font-semibold">
                确认新密码
              </label>
              <div
                className={cn(
                  "flex h-11 items-center gap-[9px] rounded-[6px] border border-input bg-card px-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/12",
                  errors.confirmPassword && "border-destructive",
                )}
              >
                <input
                  id="force-confirm-password"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  aria-invalid={errors.confirmPassword ? true : undefined}
                  aria-describedby={errors.confirmPassword ? "force-confirm-password-error" : undefined}
                  disabled={isSubmitting}
                  className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[14px] outline-none disabled:cursor-not-allowed disabled:text-muted-foreground"
                  {...register("confirmPassword")}
                />
                <button
                  type="button"
                  aria-label={showConfirm ? "隐藏密码" : "显示密码"}
                  aria-pressed={showConfirm}
                  onClick={() => setShowConfirm((value) => !value)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {showConfirm ? (
                    <EyeOff aria-hidden="true" className="size-4" />
                  ) : (
                    <Eye aria-hidden="true" className="size-4" />
                  )}
                </button>
              </div>
              {errors.confirmPassword ? (
                <p id="force-confirm-password-error" className="m-0 text-[13px] text-destructive">
                  {errors.confirmPassword.message}
                </p>
              ) : null}
            </div>

            <div id="force-password-rules" className="flex flex-col gap-[5px]">
              <p className="m-0 text-[13px] leading-[1.5] text-muted-foreground">
                8–32 位，且包含大写字母、小写字母、数字、符号中的至少 3 类
              </p>
              <ul className="m-0 flex list-none flex-col gap-[4px] p-0">
                {rules.map((rule) => (
                  <li
                    key={rule.label}
                    className={cn(
                      "flex items-center gap-[6px] text-[13px]",
                      rule.passed ? "text-success" : "text-text-faint",
                    )}
                  >
                    <Check aria-hidden="true" className="size-3" />
                    {rule.label}
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-primary text-sm font-semibold text-white transition-colors hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 aria-hidden="true" className="size-[15px] animate-spin" />
                  处理中…
                </>
              ) : (
                "确认修改"
              )}
            </button>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
