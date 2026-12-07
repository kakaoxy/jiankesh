"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Info, Lock, PencilLine, Smartphone } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import { ApiError, apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const PHONE_PATTERN = /^1[3-9]\d{9}$/;

function formatPhoneInput(value: string): string {
  if (value.length <= 3) return value;
  if (value.length <= 7) return `${value.slice(0, 3)} ${value.slice(3)}`;
  return `${value.slice(0, 3)} ${value.slice(3, 7)} ${value.slice(7)}`;
}

export function ChangePhoneDialog({ currentPhone }: { currentPhone: string }) {
  const [open, setOpen] = React.useState(false);
  const [phone, setPhone] = React.useState("");
  const [confirmPhone, setConfirmPhone] = React.useState("");
  const [error, setError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const router = useRouter();
  const { toast } = useToast();

  const valid = PHONE_PATTERN.test(phone);
  const matched = valid && phone === confirmPhone;
  const dirty = phone.length > 0 || confirmPhone.length > 0;

  function resetForm() {
    setPhone("");
    setConfirmPhone("");
    setError("");
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) resetForm();
    setOpen(nextOpen);
  }

  function updatePhone(value: string) {
    setPhone(value.replace(/\D/g, "").slice(0, 11));
    setError("");
  }

  function updateConfirmPhone(value: string) {
    setConfirmPhone(value.replace(/\D/g, "").slice(0, 11));
    setError("");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    if (!valid) {
      setError("请输入有效的 11 位手机号");
      return;
    }
    if (!matched) {
      setError("两次输入的手机号不一致");
      return;
    }
    if (phone === currentPhone) {
      setError("新手机号不能与当前手机号相同");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch("/auth/me/phone", { method: "PATCH", body: { phone } });
      toast({ title: "手机号已更新", variant: "success" });
      setOpen(false);
      resetForm();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.fieldErrors?.phone ?? err.message);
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
        variant="secondary"
        size="xs"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="h-8 gap-1.5 border-primary-border bg-primary-soft px-3 text-[11px] text-primary-text hover:border-primary-border hover:bg-primary-soft-strong"
      >
        <PencilLine aria-hidden="true" className="size-3" />
        更换手机号
      </ActionButton>

      <OverlayPanel
        open={open}
        onOpenChange={handleOpenChange}
        title="更换手机号"
        description="修改后立即生效，用于登录找回与业务通知。"
        icon={<Smartphone className="size-[18px]" />}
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
            <ActionButton type="submit" form="change-phone-form" size="sm" disabled={submitting}>
              {submitting ? "保存中…" : "确认更换"}
            </ActionButton>
          </>
        )}
      >
        <form id="change-phone-form" noValidate onSubmit={handleSubmit} className="space-y-4">
          <Field label="当前手机号" htmlFor="current-phone">
            <div className="relative">
              <Input
                id="current-phone"
                value={currentPhone}
                readOnly
                aria-describedby="change-phone-hint"
                className="bg-background pr-9 text-muted-foreground"
              />
              <Lock
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
            </div>
          </Field>

          <div
            id="change-phone-hint"
            className="flex items-start gap-2 rounded-[8px] border border-primary-border bg-primary-soft px-3 py-2.5 text-[11px] leading-[1.6] text-primary-text"
          >
            <Info aria-hidden="true" className="mt-[1px] size-3.5 shrink-0" />
            本次修改无需短信验证；请重复输入新手机号，两次一致后即可提交。
          </div>

          <Field label="新手机号" htmlFor="new-phone">
            <Input
              id="new-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={13}
              required
              aria-invalid={Boolean(error) && !valid}
              value={formatPhoneInput(phone)}
              onChange={(event) => updatePhone(event.target.value)}
              placeholder="139 0000 7821"
            />
          </Field>

          <div className="flex flex-col gap-[6px]">
            <label htmlFor="confirm-phone" className="text-xs font-semibold text-foreground">
              确认新手机号
            </label>
            <Input
              id="confirm-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={13}
              required
              aria-invalid={Boolean(error) && !matched && confirmPhone.length > 0}
              value={formatPhoneInput(confirmPhone)}
              onChange={(event) => updateConfirmPhone(event.target.value)}
              placeholder="请再次输入新手机号"
              className={cn(
                matched &&
                  "border-status-production-foreground/30 focus:border-status-production-foreground/40",
              )}
            />
            {matched ? (
              <p className="flex items-center gap-1 text-[11px] text-status-production-foreground">
                <Check aria-hidden="true" className="size-3" />
                两次输入一致
              </p>
            ) : null}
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
