"use client";

import { Check } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { mergedScopeLabel, roleDescription } from "@/components/custom/users/role-utils";
import { ApiError } from "@/lib/api-client";
import type { AssignableRole } from "@/lib/api/users";
import { cn } from "@/lib/utils";

export type UserDrawerMode = "create" | "edit";

export function DrawerFooter({
  mode,
  formId,
  submitting,
  blocked,
  onCancel,
}: {
  mode: UserDrawerMode;
  formId: string;
  submitting: boolean;
  /** 未选角色等前置条件不满足时禁用提交（§4.2-B 至少选择 1 个角色）。 */
  blocked: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex w-full items-center justify-between gap-4">
      {mode === "create" ? (
        <p className="m-0 max-w-[260px] text-[12px] leading-[1.5] text-text-faint">
          创建成功后请管理员线下告知初始密码。
        </p>
      ) : (
        <span />
      )}
      <div className="flex items-center gap-2 max-[960px]:w-full">
        <ActionButton variant="secondary" className="max-[960px]:flex-1" onClick={onCancel}>
          取消
        </ActionButton>
        <ActionButton
          type="submit"
          form={formId}
          className="max-[960px]:flex-1"
          disabled={submitting || blocked}
        >
          {submitting ? "提交中…" : mode === "create" ? "创建用户" : "保存修改"}
        </ActionButton>
      </div>
    </div>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h3 className="m-0 text-xs font-bold text-foreground">{title}</h3>
      {hint ? <span className="text-[12px] text-text-faint">{hint}</span> : null}
    </div>
  );
}

export function RolePicker({
  roles,
  selected,
  disabled,
  onChange,
  error,
}: {
  roles: AssignableRole[];
  selected: number[];
  disabled?: boolean;
  onChange: (next: number[]) => void;
  error?: string;
}) {
  function toggle(id: number) {
    if (disabled) return;
    onChange(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  }

  const selectedRoles = roles.filter((role) => selected.includes(role.id));

  return (
    <div>
      <SectionTitle title="角色与数据范围" hint="可多选，权限取并集" />
      <div className="grid grid-cols-2 gap-[10px] max-[960px]:grid-cols-1">
        {roles.map((role) => {
          const active = selected.includes(role.id);
          return (
            <button
              key={role.id}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => toggle(role.id)}
              className={cn(
                "flex flex-col gap-[6px] rounded-[8px] border bg-card p-[11px] text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-60",
                active ? "border-primary bg-primary-soft" : "border-border hover:border-border-hover",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-foreground">{role.name}</span>
                {active ? (
                  <span className="flex size-[15px] items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check aria-hidden="true" className="size-[10px]" strokeWidth={3} />
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="size-[14px] rounded-full border-[1.5px] border-input"
                  />
                )}
              </span>
              <span
                className={cn(
                  "text-[12px] leading-[1.5]",
                  active ? "text-muted-foreground" : "text-text-faint",
                )}
              >
                {roleDescription(role)}
              </span>
            </button>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="mt-[6px] text-[13px] text-destructive">
          {error}
        </p>
      ) : null}

      <div className="mt-3 rounded-[8px] border border-border bg-surface-raised p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-foreground">数据范围（自动继承）</span>
          <span className="rounded-full bg-primary-soft-strong px-2 py-[2px] text-[12px] font-semibold text-primary-text">
            {selectedRoles.length === 0 ? "未选择角色" : mergedScopeLabel(selectedRoles)}
          </span>
        </div>
        <p className="mt-[6px] mb-0 text-[12px] leading-[1.6] text-muted-foreground">
          由所选角色自动计算；多角色取并集。支行全称、政策与信贷员仅跟单、财务、管理员可见。
        </p>
      </div>
    </div>
  );
}

type FieldSetter<TName extends string> = (name: TName, error: { message: string }) => void;

export const CREATE_FIELDS = [
  "name",
  "phone",
  "account",
  "initial_password",
  "department_id",
  "role_ids",
  "remark",
] as const;

export const EDIT_FIELDS = ["name", "phone", "department_id", "role_ids", "remark"] as const;

/** 409/422 绑定到字段，其余错误显示在抽屉底部（阶段 3 §4.5）。 */
export function applyServerError<TName extends string>(
  error: unknown,
  setError: FieldSetter<TName>,
  fields: readonly TName[],
  onServerError: (message: string | null) => void,
) {
  if (!(error instanceof ApiError)) {
    onServerError("网络异常，请重试");
    return;
  }
  if (error.status === 409) {
    if (error.code === 40901 && fields.includes("account" as TName)) {
      setError("account" as TName, { message: "该登录账号已存在" });
    } else if (error.code === 40902 && fields.includes("phone" as TName)) {
      setError("phone" as TName, { message: "该手机号已被使用" });
    } else {
      onServerError(error.message);
    }
    return;
  }
  if (error.status === 422) {
    if (error.fieldErrors) {
      for (const [field, message] of Object.entries(error.fieldErrors)) {
        if ((fields as readonly string[]).includes(field)) setError(field as TName, { message });
      }
    }
    onServerError(error.message);
    return;
  }
  if (error.status === 403) {
    onServerError("你没有权限执行该操作");
    return;
  }
  onServerError(error.message || "请求失败，请稍后重试");
}
