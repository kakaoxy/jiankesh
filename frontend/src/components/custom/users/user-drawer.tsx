"use client";

import * as React from "react";
import { UserPlus } from "lucide-react";

import { OverlayPanel } from "@/components/custom/overlay-panel";
import type { AssignableRole, DepartmentItem, UserResponse } from "@/lib/api/users";
import {
  DrawerFooter,
  type UserDrawerMode,
} from "@/components/custom/users/user-drawer-parts";
import { CreateForm } from "@/components/custom/users/user-drawer-create-form";
import { EditForm } from "@/components/custom/users/user-drawer-edit-form";

export type { UserDrawerMode } from "@/components/custom/users/user-drawer-parts";

type Props = {
  mode: UserDrawerMode;
  user?: UserResponse;
  roles: AssignableRole[];
  departments: DepartmentItem[];
  currentUserId: number;
  canResetPassword: boolean;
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
          blocked={!hasRole}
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
          canResetPassword={canResetPassword}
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
