"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, KeyRound } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import { ApiError, apiFetch } from "@/lib/api-client";
import {
  PASSWORD_RULES,
  passwordByteLength,
  passwordCharLength,
  passwordClassCount,
  passwordIssues,
} from "@/lib/validation/user";
import { cn } from "@/lib/utils";

const STRENGTH_LABELS = ["弱", "一般", "良好", "强"] as const;

export function ChangePasswordDialog({ account }: { account: string }) {
  const [open, setOpen] = React.useState(false);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showCurrent, setShowCurrent] = React.useState(false);
  const [showNew, setShowNew] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [error, setError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const router = useRouter();
  const { toast } = useToast();

  const issues = passwordIssues(newPassword, account);
  const matched = newPassword.length > 0 && newPassword === confirmPassword;
  const dirty = currentPassword.length > 0 || newPassword.length > 0 || confirmPassword.length > 0;
  const classCount = passwordClassCount(newPassword);
  const strength = [
    passwordCharLength(newPassword) >= 8,
    /\p{Ll}/u.test(newPassword) && /\p{Lu}/u.test(newPassword),
    /\p{Nd}/u.test(newPassword),
    /[^\p{L}\p{N}]/u.test(newPassword),
  ].filter(Boolean).length;
  const ruleChecks = [
    { label: PASSWORD_RULES[0], ok: passwordCharLength(newPassword) >= 8 && passwordCharLength(newPassword) <= 32 },
    { label: PASSWORD_RULES[1], ok: classCount >= 3 },
    { label: PASSWORD_RULES[2], ok: newPassword.length > 0 && !/(.)\1{2,}/u.test(newPassword) },
    {
      label: PASSWORD_RULES[3],
      ok: newPassword.length > 0 && newPassword.toLowerCase() !== account.trim().toLowerCase(),
    },
    {
      label: PASSWORD_RULES[4],
      ok: newPassword.length > 0 && passwordByteLength(newPassword) <= 72,
    },
  ];
  const passedRules = ruleChecks.filter((rule) => rule.ok).length;
  const allRulesPassed = passedRules === ruleChecks.length;

  function resetForm() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setError("");
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) resetForm();
    setOpen(nextOpen);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    if (!currentPassword) {
      setError("请输入当前密码");
      return;
    }
    if (issues.length > 0) {
      setError(issues[0]);
      return;
    }
    if (newPassword === currentPassword) {
      setError("新密码不能与当前密码相同");
      return;
    }
    if (!matched) {
      setError("两次输入的新密码不一致");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch("/auth/change-password", {
        method: "POST",
        body: { current_password: currentPassword, new_password: newPassword },
      });
      toast({ title: "密码已修改", description: "其他设备已退出登录。", variant: "success" });
      setOpen(false);
      resetForm();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.fieldErrors?.new_password ?? err.fieldErrors?.current_password ?? err.message);
      } else {
        setError("修改失败，请稍后重试");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <ActionButton
        size="sm"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="mt-3 w-full"
      >
        修改密码
      </ActionButton>

      <OverlayPanel
        open={open}
        onOpenChange={handleOpenChange}
        title="修改密码"
        description="修改后其他设备将退出登录，需使用新密码重新登录。"
        icon={<KeyRound className="size-[18px]" />}
        showClose
        footerVariant="bar"
        dirty={dirty}
        submitting={submitting}
        widthClassName="w-[min(464px,calc(100vw-32px))] rounded-[14px]"
        footer={(requestClose) => (
          <>
            <ActionButton variant="secondary" size="sm" onClick={() => requestClose()}>
              取消
            </ActionButton>
            <ActionButton type="submit" form="change-password-form" size="sm" disabled={submitting}>
              {submitting ? "保存中…" : "保存新密码"}
            </ActionButton>
          </>
        )}
      >
        <form id="change-password-form" noValidate onSubmit={handleSubmit} className="space-y-4">
          <Field label="当前密码" htmlFor="current-password">
            <SecretInput
              id="current-password"
              value={currentPassword}
              onChange={(value) => {
                setCurrentPassword(value);
                setError("");
              }}
              autoComplete="current-password"
              placeholder="请输入当前密码"
              show={showCurrent}
              onToggle={() => setShowCurrent((value) => !value)}
            />
          </Field>

          <Field label="新密码" htmlFor="new-password">
            <SecretInput
              id="new-password"
              value={newPassword}
              onChange={(value) => {
                setNewPassword(value);
                setError("");
              }}
              autoComplete="new-password"
              placeholder="8–32 位，至少 3 类字符"
              show={showNew}
              onToggle={() => setShowNew((value) => !value)}
            />
            <div className="mt-2 flex items-center gap-2">
              <span className="shrink-0 text-[10px] text-muted-foreground">强度</span>
              <div className="flex flex-1 gap-1">
                {Array.from({ length: 4 }, (_, index) => (
                  <span
                    key={index}
                    className={cn(
                      "h-1 flex-1 rounded-full transition-colors",
                      index < strength ? "bg-success" : "bg-divider-users",
                    )}
                  />
                ))}
              </div>
              <span className="w-7 shrink-0 text-right text-[10px] text-muted-foreground">
                {newPassword ? STRENGTH_LABELS[Math.max(0, strength - 1)] : "—"}
              </span>
            </div>
          </Field>

          <div className="flex flex-col gap-[6px]">
            <label htmlFor="confirm-password" className="text-xs font-semibold text-foreground">
              确认新密码
            </label>
            <SecretInput
              id="confirm-password"
              value={confirmPassword}
              onChange={(value) => {
                setConfirmPassword(value);
                setError("");
              }}
              autoComplete="new-password"
              placeholder="请再次输入新密码"
              show={showConfirm}
              onToggle={() => setShowConfirm((value) => !value)}
              matched={matched}
            />
            {matched ? (
              <p className="flex items-center gap-1 text-[11px] text-status-production-foreground">
                <Check aria-hidden="true" className="size-3" />
                两次输入一致
              </p>
            ) : null}
          </div>

          <div className="rounded-[8px] border border-divider-users bg-background px-3 py-2.5">
            <ul className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-[11px] min-[640px]:grid-cols-2">
              {ruleChecks.map((rule) => (
                <li key={rule.label} className="flex items-start gap-1.5">
                  <span
                    className={cn(
                      "mt-[1px] flex size-3.5 shrink-0 items-center justify-center rounded-full",
                      rule.ok
                        ? "bg-status-production text-status-production-foreground"
                        : "border border-input text-text-faint",
                    )}
                  >
                    {rule.ok ? (
                      <Check aria-hidden="true" className="size-2.5" />
                    ) : (
                      <span aria-hidden="true" className="size-1 rounded-full bg-text-faint" />
                    )}
                  </span>
                  <span className={rule.ok ? "text-foreground" : "text-muted-foreground"}>{rule.label}</span>
                </li>
              ))}
            </ul>
            <p
              className={cn(
                "mt-2 text-[10.5px]",
                allRulesPassed ? "text-status-production-foreground" : "text-muted-foreground",
              )}
            >
              已满足 {passedRules}/{ruleChecks.length}
            </p>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2 text-[11px] leading-[1.6] text-primary-text"
            >
              {error}
            </p>
          ) : null}
        </form>
      </OverlayPanel>
    </>
  );
}

function SecretInput({
  id,
  value,
  onChange,
  autoComplete,
  placeholder,
  show,
  onToggle,
  matched = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  placeholder: string;
  show: boolean;
  onToggle: () => void;
  matched?: boolean;
}) {
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className={cn(
          "pr-10",
          matched && "border-status-production-foreground/30 focus:border-status-production-foreground/40",
        )}
      />
      <button
        type="button"
        aria-label={show ? "隐藏密码" : "显示密码"}
        aria-pressed={show}
        onClick={onToggle}
        className="absolute top-1/2 right-1 flex size-[30px] -translate-y-1/2 items-center justify-center rounded-[5px] text-muted-foreground hover:bg-divider-users hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
      >
        {show ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
      </button>
    </div>
  );
}
