"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Eye, EyeOff, Lock, UserPlus } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Switch, Textarea } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import { mergedScopeLabel, roleDescription } from "@/components/custom/users/role-utils";
import { ApiError } from "@/lib/api-client";
import type { AssignableRole, DepartmentItem, UserResponse } from "@/lib/api/users";
import { createUser, updateUser, updateUserRoles } from "@/lib/api/users";
import {
  createUserSchema,
  generatePassword,
  passwordIssues,
  updateUserSchema,
  type CreateUserValues,
  type UpdateUserValues,
} from "@/lib/validation/user";
import { cn } from "@/lib/utils";

export type UserDrawerMode = "create" | "edit";

type Props = {
  mode: UserDrawerMode;
  user?: UserResponse;
  roles: AssignableRole[];
  departments: DepartmentItem[];
  currentUserId: number;
  canResetPassword: boolean;
  /** demo 模式只读：可打开抽屉查看，但禁止提交与重置密码（03-用户管理 §4）。 */
  readOnly?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onResetPassword: (user: UserResponse) => void;
};

export function UserDrawer({
  mode,
  user,
  roles,
  departments,
  currentUserId,
  canResetPassword,
  readOnly = false,
  onClose,
  onSaved,
  onResetPassword,
}: Props) {
  const editingSelf = mode === "edit" && user?.id === currentUserId;
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [showPassword, setShowPassword] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [hasRole, setHasRole] = React.useState(mode === "edit");

  return (
    <OverlayPanel
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      variant="drawer"
      icon={<UserPlus aria-hidden="true" className="size-[18px]" strokeWidth={1.9} />}
      title={mode === "create" ? "新建用户" : "编辑用户"}
      description={
        mode === "create" ? "创建账号并分配角色与数据范围" : "修改账号信息与角色分配"
      }
      dirty={dirty}
      submitting={submitting}
      footer={(requestClose) => (
        <DrawerFooter
          mode={mode}
          formId="user-drawer-form"
          submitting={submitting}
          blocked={!hasRole || readOnly}
          readOnly={readOnly}
          onCancel={requestClose}
        />
      )}
    >
      {mode === "create" ? (
        <CreateForm
          roles={roles}
          departments={departments}
          onSaved={onSaved}
          onServerError={setServerError}
          serverError={serverError}
          showPassword={showPassword}
          onTogglePassword={() => setShowPassword((value) => !value)}
          onStateChange={(next) => {
            setDirty(next.dirty);
            setSubmitting(next.submitting);
            setHasRole(next.hasRole);
          }}
        />
      ) : (
        <EditForm
          user={user as UserResponse}
          roles={roles}
          departments={departments}
          editingSelf={editingSelf}
          canResetPassword={canResetPassword && !readOnly}
          onSaved={onSaved}
          onResetPassword={onResetPassword}
          onServerError={setServerError}
          serverError={serverError}
          onStateChange={(next) => {
            setDirty(next.dirty);
            setSubmitting(next.submitting);
            setHasRole(next.hasRole);
          }}
        />
      )}
    </OverlayPanel>
  );
}

function DrawerFooter({
  mode,
  formId,
  submitting,
  blocked,
  readOnly,
  onCancel,
}: {
  mode: UserDrawerMode;
  formId: string;
  submitting: boolean;
  /** 未选角色等前置条件不满足时禁用提交（§4.2-B 至少选择 1 个角色）。 */
  blocked: boolean;
  readOnly: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex w-full items-center justify-between gap-4">
      {readOnly ? (
        <p className="m-0 max-w-[260px] text-[9.5px] leading-[1.5] text-text-faint">
          演示模式只读：示例数据不会被修改。
        </p>
      ) : mode === "create" ? (
        <p className="m-0 max-w-[260px] text-[9.5px] leading-[1.5] text-text-faint">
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
          {readOnly ? "演示模式只读" : submitting ? "提交中…" : mode === "create" ? "创建用户" : "保存修改"}
        </ActionButton>
      </div>
    </div>
  );
}

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h3 className="m-0 text-xs font-bold text-foreground">{title}</h3>
      {hint ? <span className="text-[10px] text-text-faint">{hint}</span> : null}
    </div>
  );
}

function RolePicker({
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
                <span className="text-[11.5px] font-bold text-foreground">{role.name}</span>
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
                  "text-[9.5px] leading-[1.5]",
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
        <p role="alert" className="mt-[6px] text-[11px] text-destructive">
          {error}
        </p>
      ) : null}

      <div className="mt-3 rounded-[8px] border border-border bg-surface-raised p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-foreground">数据范围（自动继承）</span>
          <span className="rounded-full bg-primary-soft-strong px-2 py-[2px] text-[9.5px] font-semibold text-primary-text">
            {selectedRoles.length === 0 ? "未选择角色" : mergedScopeLabel(selectedRoles)}
          </span>
        </div>
        <p className="mt-[6px] mb-0 text-[10px] leading-[1.6] text-muted-foreground">
          由所选角色自动计算；多角色取并集。支行全称、政策与信贷员仅跟单、财务、管理员可见。
        </p>
      </div>
    </div>
  );
}

function CreateForm({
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
              className="mt-[6px] self-start text-[9.5px] font-semibold text-primary-text hover:text-primary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              生成随机密码
            </button>
            {password ? null : (
              <span className="mt-[2px] text-[9.5px] leading-[1.5] text-text-faint">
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
            <p className="mt-[3px] mb-0 text-[10px] text-text-faint">关闭后账号为待激活状态。</p>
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
          <span className="absolute right-2 bottom-2 text-[11px] text-text-faint">
            {remark.length}/200
          </span>
        </div>
        {errors.remark?.message ? (
          <p role="alert" className="mt-[6px] text-[11px] text-destructive">
            {errors.remark.message}
          </p>
        ) : null}
      </section>

      {serverError ? (
        <p role="alert" className="m-0 rounded-[6px] bg-danger-soft px-3 py-2 text-[11px] text-danger-deep">
          {serverError}
        </p>
      ) : null}
    </form>
  );
}

function EditForm({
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
      });
      const currentRoleIds = user.roles.map((role) => role.id).sort((a, b) => a - b);
      const nextRoleIds = [...values.role_ids].sort((a, b) => a - b);
      const rolesChanged = currentRoleIds.join(",") !== nextRoleIds.join(",");
      if (rolesChanged) {
        // TODO(task-5): 后端 `UserUpdate` 尚未支持 role_ids（backend/app/schemas/user.py
        // 明确不含），暂保留第二次请求；待后端提供单次更新接口后合并为一次事务提交。
        await updateUserRoles(user.id, nextRoleIds);
      }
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
              <span className="text-[9.5px] text-text-faint">不能修改自己的部门。</span>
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
        <p className="m-0 text-[10px] text-muted-foreground">不能修改自己的角色。</p>
      ) : null}

      <section>
        <SectionTitle title="账号状态" />
        <p className="m-0 text-[11px] text-muted-foreground">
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
          <span className="absolute right-2 bottom-2 text-[11px] text-text-faint">
            {remark.length}/200
          </span>
        </div>
      </section>

      {serverError ? (
        <p role="alert" className="m-0 rounded-[6px] bg-danger-soft px-3 py-2 text-[11px] text-danger-deep">
          {serverError}
        </p>
      ) : null}
    </form>
  );
}

const STATUS_TEXT: Record<string, string> = {
  active: "启用",
  disabled: "已停用",
  pending: "待激活",
};

type FieldSetter<TName extends string> = (name: TName, error: { message: string }) => void;

const CREATE_FIELDS = [
  "name",
  "phone",
  "account",
  "initial_password",
  "department_id",
  "role_ids",
  "remark",
] as const;

const EDIT_FIELDS = ["name", "phone", "department_id", "role_ids", "remark"] as const;

/** 409/422 绑定到字段，其余错误显示在抽屉底部（阶段 3 §4.5）。 */
function applyServerError<TName extends string>(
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


