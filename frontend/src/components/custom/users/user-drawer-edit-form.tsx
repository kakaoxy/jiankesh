"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Lock } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import {
  EDIT_FIELDS,
  RolePicker,
  SectionTitle,
  applyServerError,
} from "@/components/custom/users/user-drawer-parts";
import type { AssignableRole, DepartmentItem, UserResponse } from "@/lib/api/users";
import { updateUser } from "@/lib/api/users";
import {
  updateUserSchema,
  type UpdateUserValues,
} from "@/lib/validation/user";

const STATUS_TEXT: Record<string, string> = {
  active: "启用",
  disabled: "已停用",
  pending: "待激活",
};

export function EditForm({
  user,
  roles,
  departments,
  editingSelf,
  canResetPassword,
  onSaved,
  onResetPassword,
  onServerError,
  serverError,
  onStateChange,
}: {
  user: UserResponse;
  roles: AssignableRole[];
  departments: DepartmentItem[];
  editingSelf: boolean;
  canResetPassword: boolean;
  onSaved: (message: string) => void;
  onResetPassword: (user: UserResponse) => void;
  onServerError: (message: string | null) => void;
  serverError: string | null;
  onStateChange: (state: { dirty: boolean; submitting: boolean; hasRole: boolean }) => void;
}) {
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<UpdateUserValues>({
    resolver: zodResolver(updateUserSchema),
    mode: "onBlur",
    defaultValues: {
      name: user.name,
      phone: "",
      department_id: user.department.id,
      role_ids: user.roles.map((role) => role.id),
      remark: user.remark ?? "",
    },
  });

  const roleIds = useWatch({ control, name: "role_ids" });
  const departmentId = useWatch({ control, name: "department_id" });
  const remark = useWatch({ control, name: "remark" }) ?? "";

  React.useEffect(() => {
    onStateChange({ dirty: isDirty, submitting: isSubmitting, hasRole: roleIds.length > 0 });
  }, [isDirty, isSubmitting, roleIds.length, onStateChange]);

  async function onSubmit(values: UpdateUserValues) {
    onServerError(null);
    try {
      await updateUser(user.id, {
        name: values.name,
        phone: values.phone ? values.phone : null,
        department_id: values.department_id,
        // 空字符串必须原样提交：后端用 `remark is not None` 判断是否更新，
        // 传 null 会被当作“不修改”，导致备注无法清空。
        remark: values.remark ?? "",
        role_ids: values.role_ids,
      });
      onSaved("用户信息已更新");
    } catch (error) {
      applyServerError(error, setError, EDIT_FIELDS, onServerError);
    }
  }

  return (
    <form id="user-drawer-form" noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <section>
        <SectionTitle title="基本信息" hint="手机号用于登录与身份核验" />
        <div className="grid grid-cols-2 gap-x-3 gap-y-[14px] max-[960px]:grid-cols-1">
          <Field label="姓名" htmlFor="user-name" required error={errors.name?.message}>
            <Input
              id="user-name"
              placeholder="请输入真实姓名"
              maxLength={20}
              autoComplete="name"
              aria-invalid={Boolean(errors.name)}
              {...register("name")}
            />
          </Field>
          <Field
            label="手机号"
            htmlFor="user-phone"
            error={errors.phone?.message}
            description={`当前 ${user.phone_masked}，留空表示不修改`}
          >
            <Input
              id="user-phone"
              type="tel"
              inputMode="numeric"
              placeholder="11 位手机号"
              maxLength={11}
              aria-invalid={Boolean(errors.phone)}
              {...register("phone")}
            />
          </Field>
          <Field
            label="登录账号"
            htmlFor="user-account"
            description="创建后不可修改"
          >
            <div className="relative">
              <Input
                id="user-account"
                value={user.account}
                readOnly
                disabled
                className="pr-9"
              />
              <Lock
                aria-hidden="true"
                className="absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-text-faint"
              />
            </div>
          </Field>
          {canResetPassword ? (
            <Field label="密码" htmlFor="user-reset-password">
              <ActionButton
                id="user-reset-password"
                variant="secondary"
                size="sm"
                className="h-[38px]"
                onClick={() => onResetPassword(user)}
              >
                重置密码
              </ActionButton>
            </Field>
          ) : null}
          <Field
            label="归属部门"
            htmlFor="user-department"
            required
            error={errors.department_id?.message}
            className="col-span-2 max-[960px]:col-span-1"
          >
            <Select
              id="user-department"
              controlSize="form"
              value={String(departmentId)}
              disabled={editingSelf}
              aria-invalid={Boolean(errors.department_id)}
              onChange={(event) => {
                const next = Number(event.target.value);
                setValue("department_id", Number.isFinite(next) ? next : 0, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
              }}
            >
              {departments.map((department) => (
                <option key={department.id} value={String(department.id)}>
                  {department.name}
                </option>
              ))}
            </Select>
            {editingSelf ? (
              <span className="text-[12px] text-text-faint">不能修改自己的部门。</span>
            ) : null}
          </Field>
        </div>
      </section>

      <RolePicker
        roles={roles}
        selected={roleIds}
        disabled={editingSelf}
        error={errors.role_ids?.message}
        onChange={(next) =>
          setValue("role_ids", next, { shouldDirty: true, shouldValidate: true })
        }
      />
      {editingSelf ? (
        <p className="m-0 text-[12px] text-muted-foreground">不能修改自己的角色。</p>
      ) : null}

      <section>
        <SectionTitle title="账号状态" />
        <p className="m-0 text-[13px] text-muted-foreground">
          当前状态：{STATUS_TEXT[user.status] ?? user.status}。启停请在列表行操作中执行。
        </p>
      </section>

      <section>
        <SectionTitle title="备注" />
        <div className="relative">
          <Textarea
            id="user-remark"
            placeholder="可填写岗位、负责区域等说明，仅管理员可见"
            maxLength={200}
            aria-invalid={Boolean(errors.remark)}
            {...register("remark")}
          />
          <span className="absolute right-2 bottom-2 text-[13px] text-text-faint">
            {remark.length}/200
          </span>
        </div>
      </section>

      {serverError ? (
        <p role="alert" className="m-0 rounded-[6px] bg-danger-soft px-3 py-2 text-[13px] text-danger-deep">
          {serverError}
        </p>
      ) : null}
    </form>
  );
}
