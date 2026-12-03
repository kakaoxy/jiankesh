"use client";

import * as React from "react";
import { Check, Copy, KeyRound } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import type { UserResponse } from "@/lib/api/users";
import { resetUserPassword } from "@/lib/api/users";

type Stage = "confirm" | "result";

/**
 * 重置密码：确认 → 一次性展示临时密码（阶段 3 §3.6）。
 * 关闭后明文不可再查看，因此不在任何 store 里保留。
 */
export function ResetPasswordDialog({
  user,
  onClose,
  onDone,
}: {
  user: UserResponse;
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [stage, setStage] = React.useState<Stage>("confirm");
  const [password, setPassword] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  async function confirm() {
    setSubmitting(true);
    setError(null);
    try {
      const result = await resetUserPassword(user.id);
      setPassword(result.temporary_password);
      setStage("result");
    } catch (caught) {
      const message =
        caught instanceof Error && caught.message ? caught.message : "重置失败，请稍后重试";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function copy() {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      toast({ title: "临时密码已复制" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "复制失败，请手动选择复制", variant: "error" });
    }
  }

  if (stage === "confirm") {
    return (
      <OverlayPanel
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        variant="modal"
        icon={<KeyRound aria-hidden="true" className="size-4" />}
        title="重置密码"
        footer={
          <>
            <ActionButton variant="secondary" onClick={onClose} disabled={submitting}>
              取消
            </ActionButton>
            <ActionButton onClick={confirm} disabled={submitting}>
              {submitting ? "重置中…" : "重置密码"}
            </ActionButton>
          </>
        }
      >
        <p className="m-0 text-[12.5px] leading-[1.6] text-muted-foreground">
          将生成新的临时密码，请管理员线下告知 {user.phone_masked}；用户首次登录需修改。
        </p>
        {error ? (
          <p role="alert" className="mt-3 mb-0 text-[11px] text-destructive">
            {error}
          </p>
        ) : null}
      </OverlayPanel>
    );
  }

  return (
    <OverlayPanel
      open
      onOpenChange={(open) => {
        if (!open) onDone();
      }}
      variant="modal"
      icon={<KeyRound aria-hidden="true" className="size-4" />}
      title="新的临时密码"
      footer={
        <ActionButton
          onClick={() => {
            onDone();
          }}
        >
          已完成
        </ActionButton>
      }
    >
      <p className="m-0 text-[12.5px] leading-[1.6] text-muted-foreground">
        关闭后将无法再次查看，请立即线下告知 {user.name}（{user.account}）。
      </p>
      <div className="mt-4 flex items-center justify-between gap-3 rounded-[8px] border border-border bg-surface-raised px-3 py-3">
        <code className="min-w-0 flex-1 truncate font-mono text-base tracking-[0.02em] text-foreground">
          {password}
        </code>
        <ActionButton variant="secondary" size="sm" onClick={copy}>
          {copied ? (
            <Check aria-hidden="true" className="size-3.5" />
          ) : (
            <Copy aria-hidden="true" className="size-3.5" />
          )}
          {copied ? "已复制" : "复制"}
        </ActionButton>
      </div>
    </OverlayPanel>
  );
}
