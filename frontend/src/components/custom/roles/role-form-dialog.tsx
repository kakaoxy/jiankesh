"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";

import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { ApiError } from "@/lib/api-client";
import { createRole, updateRole, type RoleSummary } from "@/lib/api/roles";
import {
  createRoleSchema,
  updateRoleSchema,
  type CreateRoleValues,
  type UpdateRoleValues,
} from "@/lib/validation/role";

export type RoleFormMode = "create" | "edit";

type Props = {
  mode: RoleFormMode;
  role?: RoleSummary;
  roles: RoleSummary[];
  onClose: () => void;
  onSaved: (roleId: number, message: string) => void;
};

export function RoleFormDialog({ mode, role, roles, onClose, onSaved }: Props) {
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);

  return (
    <OverlayPanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      variant="modal"
      widthClassName="w-[min(480px,calc(100vw-32px))]"
      title={mode === "create" ? "新建角色" : "编辑角色信息"}
      description={
        mode === "create" ? "创建角色后可继续配置功能权限与数据范围。" : "角色标识创建后不可修改。"
      }
      dirty={dirty}
      submitting={submitting}
      footer={(requestClose) => (
        <div className="flex items-center justify-end gap-2 max-[640px]:w-full">
          <button
            type="button"
            onClick={requestClose}
            className="h-9 rounded-[6px] border border-input bg-card px-[14px] text-xs font-semibold text-foreground hover:bg-surface-raised max-[640px]:flex-1"
          >
            取消
          </button>
          <button
            type="submit"
            form="role-form"
            disabled={submitting}
            className="h-9 rounded-[6px] bg-primary px-[14px] text-xs font-semibold text-primary-foreground hover:bg-primary-strong disabled:cursor-not-allowed disabled:opacity-45 max-[640px]:flex-1"
          >
            {submitting ? "保存中…" : mode === "create" ? "创建角色" : "保存"}
          </button>
        </div>
      )}
    >
      {mode === "create" ? (
        <CreateForm
          roles={roles}
          submitting={submitting}
          serverError={serverError}
          onStateChange={(next) => {
            setDirty(next.dirty);
            setSubmitting(next.submitting);
          }}
          onServerError={setServerError}
          onSaved={(roleId) => onSaved(roleId, "角色已创建")}
        />
      ) : (
        <EditForm
          role={role as RoleSummary}
          isBuiltin={(role as RoleSummary).is_builtin}
          submitting={submitting}
          serverError={serverError}
          onStateChange={(next) => {
            setDirty(next.dirty);
            setSubmitting(next.submitting);
          }}
          onServerError={setServerError}
          onSaved={(roleId) => onSaved(roleId, "角色信息已更新")}
        />
      )}
    </OverlayPanel>
  );
}

type FormState = { dirty: boolean; submitting: boolean };

function CreateForm({
  roles,
  submitting,
  serverError,
  onStateChange,
  onServerError,
  onSaved,
}: {
  roles: RoleSummary[];
  submitting: boolean;
  serverError: string | null;
  onStateChange: (state: FormState) => void;
  onServerError: (message: string | null) => void;
  onSaved: (roleId: number) => void;
}) {
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<CreateRoleValues>({
    resolver: zodResolver(createRoleSchema),
    mode: "onBlur",
    defaultValues: { name: "", code: "", description: "", copy_from_role_id: null },
  });

  const copyFrom = useWatch({ control, name: "copy_from_role_id" });

  React.useEffect(() => {
    onStateChange({ dirty: isDirty, submitting: isSubmitting });
  }, [isDirty, isSubmitting, onStateChange]);

  async function submit(values: CreateRoleValues) {
    onServerError(null);
    try {
      const detail = await createRole({
        name: values.name,
        code: values.code,
        description: values.description ? values.description : null,
        ...(values.copy_from_role_id ? {} : { data_scope: "self" as const }),
        copy_from_role_id: values.copy_from_role_id,
      });
      onSaved(detail.id);
    } catch (error) {
      if (error instanceof ApiError && error.code === 40906) {
        setError("code", { message: "角色标识已存在" });
        return;
      }
      if (error instanceof ApiError && error.fieldErrors) {
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          if (field === "name" || field === "code" || field === "description") {
            setError(field, { message });
          }
        }
        return;
      }
      onServerError(error instanceof ApiError ? error.message : "网络异常，请重试");
    }
  }

  return (
    <form id="role-form" onSubmit={handleSubmit(submit)} className="flex flex-col gap-[14px]" noValidate>
      <Field label="角色名称" htmlFor="role-name" required error={errors.name?.message}>
        <Input
          id="role-name"
          autoFocus
          placeholder="例如：区域主管"
          aria-invalid={errors.name ? true : undefined}
          {...register("name")}
        />
      </Field>
      <Field
        label="角色标识"
        htmlFor="role-code"
        required
        error={errors.code?.message}
        description="小写字母、数字或下划线，3–32 位；创建后不可修改。"
      >
        <Input
          id="role-code"
          placeholder="例如：region_manager"
          aria-invalid={errors.code ? true : undefined}
          {...register("code")}
        />
      </Field>
      <Field label="描述" htmlFor="role-description" error={errors.description?.message}>
        <Textarea
          id="role-description"
          placeholder="说明该角色的职责范围（选填）"
          maxLength={100}
          {...register("description")}
        />
      </Field>
      <Field
        label="复制权限自"
        htmlFor="role-copy-from"
        error={errors.copy_from_role_id?.message}
        description={
          copyFrom === null
            ? "默认不复制，新角色从空白权限开始。"
            : "将复制该角色已授予的权限与其数据范围。"
        }
      >
        <Select
          id="role-copy-from"
          controlSize="form"
          {...register("copy_from_role_id", {
            // 下拉未选择时浏览器给空串，统一归一为 null；非法值同样按“不复制”处理。
            setValueAs: (value: string) => {
              const parsed = Number(value);
              return value === "" || Number.isNaN(parsed) || parsed <= 0 ? null : parsed;
            },
          })}
        >
          <option value="">不复制</option>
          {roles.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      </Field>
      {serverError ? (
        <p role="alert" className="m-0 text-[11.5px] text-destructive">
          {serverError}
        </p>
      ) : null}
      <button type="submit" className="hidden" disabled={submitting} aria-hidden="true" />
    </form>
  );
}

function EditForm({
  role,
  isBuiltin,
  submitting,
  serverError,
  onStateChange,
  onServerError,
  onSaved,
}: {
  role: RoleSummary;
  isBuiltin: boolean;
  submitting: boolean;
  serverError: string | null;
  onStateChange: (state: FormState) => void;
  onServerError: (message: string | null) => void;
  onSaved: (roleId: number) => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<UpdateRoleValues>({
    resolver: zodResolver(updateRoleSchema),
    mode: "onBlur",
    defaultValues: { name: role.name, description: role.description ?? "" },
  });

  React.useEffect(() => {
    onStateChange({ dirty: isDirty, submitting: isSubmitting });
  }, [isDirty, isSubmitting, onStateChange]);

  // 内置角色影响所有成员，保存前二次确认（§3.9）。
  const [pendingValues, setPendingValues] = React.useState<UpdateRoleValues | null>(null);

  async function persist(values: UpdateRoleValues) {
    onServerError(null);
    try {
      await updateRole(role.id, {
        name: values.name,
        description: values.description ? values.description : null,
      });
      onSaved(role.id);
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) {
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          if (field === "name" || field === "description") setError(field, { message });
        }
        return;
      }
      onServerError(error instanceof ApiError ? error.message : "网络异常，请重试");
    }
  }

  function submit(values: UpdateRoleValues) {
    if (!isBuiltin) {
      void persist(values);
      return;
    }
    setPendingValues(values);
  }

  return (
    <>
      <form
        id="role-form"
        onSubmit={handleSubmit(submit)}
        className="flex flex-col gap-[14px]"
        noValidate
      >
      <Field label="角色名称" htmlFor="role-name" required error={errors.name?.message}>
        <Input
          id="role-name"
          autoFocus
          aria-invalid={errors.name ? true : undefined}
          {...register("name")}
        />
      </Field>
      <Field label="角色标识" htmlFor="role-code" description="创建后不可修改。">
        <Input id="role-code" value={role.code} disabled readOnly />
      </Field>
      <Field label="描述" htmlFor="role-description" error={errors.description?.message}>
        <Textarea
          id="role-description"
          maxLength={100}
          placeholder="说明该角色的职责范围（选填）"
          {...register("description")}
        />
      </Field>
      {serverError ? (
        <p role="alert" className="m-0 text-[11.5px] text-destructive">
          {serverError}
        </p>
      ) : null}
      <button type="submit" className="hidden" disabled={submitting} aria-hidden="true" />
      </form>
    <ConfirmDialog
      open={pendingValues !== null}
      onOpenChange={(open) => {
        if (!open) setPendingValues(null);
      }}
      title="内置角色变更"
      description="内置角色变更会影响所有成员，确认继续？"
      confirmText="确认保存"
      onConfirm={() => {
        const values = pendingValues;
        setPendingValues(null);
        if (values) void persist(values);
      }}
    />
    </>
  );
}
