"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";

import { Field, Input, Select, Switch, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  CREATE_FIELDS,
  RolePicker,
  SectionTitle,
  applyServerError,
} from "@/components/custom/users/user-drawer-parts";
import type { AssignableRole, DepartmentItem } from "@/lib/api/users";
import { createUser } from "@/lib/api/users";
import {
  createUserSchema,
  generatePassword,
  passwordIssues,
  type CreateUserValues,
} from "@/lib/validation/user";

export function CreateForm({
  roles,
  departments,
  onSaved,
  onServerError,
  serverError,
  showPassword,
  onTogglePassword,
  onStateChange,
}: {
  roles: AssignableRole[];
  departments: DepartmentItem[];
  onSaved: (message: string) => void;
  onServerError: (message: string | null) => void;
  serverError: string | null;
  showPassword: boolean;
  onTogglePassword: () => void;
  onStateChange: (state: { dirty: boolean; submitting: boolean; hasRole: boolean }) => void;
}) {
  const { toast } = useToast();
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    mode: "onBlur",
    defaultValues: {
      name: "",
      phone: "",
      account: "",
      initial_password: "",
      department_id: 0,
      role_ids: [],
      remark: "",
      enabled: true,
    },
  });

  const roleIds = useWatch({ control, name: "role_ids" });
  const departmentId = useWatch({ control, name: "department_id" });
  const enabled = useWatch({ control, name: "enabled" });
  const remark = useWatch({ control, name: "remark" }) ?? "";
  const password = useWatch({ control, name: "initial_password" });

  React.useEffect(() => {
    onStateChange({ dirty: isDirty, submitting: isSubmitting, hasRole: roleIds.length > 0 });
  }, [isDirty, isSubmitting, roleIds.length, onStateChange]);

  function fillRandomPassword() {
    const next = generatePassword();
    setValue("initial_password", next, { shouldDirty: true, shouldValidate: true });
    onTogglePasswordIfHidden();
    toast({ title: "已生成随机密码" });
  }

  const [plainVisible, setPlainVisible] = React.useState(false);
  function onTogglePasswordIfHidden() {
    setPlainVisible(true);
  }

  async function onSubmit(values: CreateUserValues) {
    onServerError(null);
    const issues = passwordIssues(values.initial_password, values.account);
    if (issues.length > 0) {
      setError("initial_password", {
        message: "密码需 8–32 位且包含至少 3 类字符，不能与账号相同或含连续重复字符",
      });
      return;
    }
    try {
      await createUser({
        name: values.name,
        phone: values.phone,
        account: values.account,
        initial_password: values.initial_password,
        department_id: values.department_id,
        role_ids: values.role_ids,
        remark: values.remark ? values.remark : null,
        enabled: values.enabled,
      });
      onSaved("用户已创建");
    } catch (error) {
      applyServerError(error, setError, CREATE_FIELDS, onServerError);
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
              aria-describedby={errors.name ? "user-name-error" : undefined}
              {...register("name")}
            />
          </Field>
          <Field label="手机号" htmlFor="user-phone" required error={errors.phone?.message}>
            <Input
              id="user-phone"
              type="tel"
              inputMode="numeric"
              placeholder="11 位手机号"
              maxLength={11}
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={errors.phone ? "user-phone-error" : undefined}
              {...register("phone")}
            />
          </Field>
          <Field
            label="登录账号"
            htmlFor="user-account"
            required
            error={errors.account?.message}
            description="创建后不可修改"
          >
            <Input
              id="user-account"
              placeholder="建议使用姓名拼音"
              autoComplete="username"
              aria-invalid={Boolean(errors.account)}
              aria-describedby={errors.account ? "user-account-error" : "user-account-description"}
              {...register("account")}
            />
          </Field>
          <Field
            label="初始密码"
            htmlFor="user-password"
            required
            error={errors.initial_password?.message}
          >
            <div className="relative">
              <Input
                id="user-password"
                type={plainVisible || showPassword ? "text" : "password"}
                className="pr-10"
                aria-invalid={Boolean(errors.initial_password)}
                aria-describedby={errors.initial_password ? "user-password-error" : undefined}
                {...register("initial_password")}
              />
              <button
                type="button"
                aria-label={plainVisible || showPassword ? "隐藏密码" : "显示密码"}
                onClick={() => {
                  if (plainVisible) setPlainVisible(false);
                  onTogglePassword();
                }}
                className="absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-[6px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                {plainVisible || showPassword ? (
                  <EyeOff aria-hidden="true" className="size-3.5" />
                ) : (
                  <Eye aria-hidden="true" className="size-3.5" />
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={fillRandomPassword}
              className="mt-[6px] self-start text-[12px] font-semibold text-primary-text hover:text-primary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              生成随机密码
            </button>
            {password ? null : (
              <span className="mt-[2px] text-[12px] leading-[1.5] text-text-faint">
                需 8–32 位且包含至少 3 类字符。
              </span>
            )}
          </Field>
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
              value={departmentId === 0 ? "" : String(departmentId)}
              aria-invalid={Boolean(errors.department_id)}
              aria-describedby={errors.department_id ? "user-department-error" : undefined}
              onChange={(event) => {
                const next = Number(event.target.value);
                setValue("department_id", Number.isFinite(next) ? next : 0, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
              }}
            >
              <option value="">请选择归属部门</option>
              {departments.map((department) => (
                <option key={department.id} value={String(department.id)}>
                  {department.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </section>

      <RolePicker
        roles={roles}
        selected={roleIds}
        error={errors.role_ids?.message}
        onChange={(next) =>
          setValue("role_ids", next, { shouldDirty: true, shouldValidate: true })
        }
      />

      <section>
        <SectionTitle title="账号状态" />
        <div className="flex items-center justify-between gap-3 rounded-[8px] border border-border px-[11px] py-[9px]">
          <div>
            <p className="m-0 text-xs font-semibold text-foreground">创建后立即启用</p>
            <p className="mt-[3px] mb-0 text-[12px] text-text-faint">关闭后账号为待激活状态。</p>
          </div>
          <Switch
            id="user-enabled"
            label="创建后立即启用"
            checked={enabled}
            onCheckedChange={(next) =>
              setValue("enabled", next, { shouldDirty: true, shouldValidate: true })
            }
          />
        </div>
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
        {errors.remark?.message ? (
          <p role="alert" className="mt-[6px] text-[13px] text-destructive">
            {errors.remark.message}
          </p>
        ) : null}
      </section>

      {serverError ? (
        <p role="alert" className="m-0 rounded-[6px] bg-danger-soft px-3 py-2 text-[13px] text-danger-deep">
          {serverError}
        </p>
      ) : null}
    </form>
  );
}
