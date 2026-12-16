"use client";

import * as React from "react";

import type { PermissionDefinition, PermissionGroup, PermissionResource } from "@/lib/api/roles";
import { cn } from "@/lib/utils";

const ACTION_ORDER = ["view", "create", "update", "delete", "export"] as const;
const ACTION_HEADERS = ["查看", "新增", "编辑", "删除", "导出"] as const;

/** 统计已授予且可授予的权限数（分母取后端 applicable_total，不可授予键不计入，§3.6）。 */
export function countGranted(groups: PermissionGroup[], grantedKeys: string[]): number {
  const granted = new Set(grantedKeys);
  let count = 0;
  for (const group of groups) {
    for (const resource of group.resources) {
      for (const permission of resource.permissions) {
        if (permission.applicable && granted.has(permission.key)) count += 1;
      }
    }
  }
  return count;
}

export function PermissionMatrix({
  groups,
  grantedKeys,
  readOnly,
  disabled,
  onChange,
}: {
  groups: PermissionGroup[];
  grantedKeys: string[];
  readOnly: boolean;
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const granted = React.useMemo(() => new Set(grantedKeys), [grantedKeys]);

  function toggle(
    permission: PermissionDefinition,
    checked: boolean,
    canAutoGrantView: boolean,
  ) {
    if (readOnly || disabled) return;
    // 权限键形如 <模块>.<资源>.<动作>，资源前缀取去掉动作后的部分（order.dispatch.delete → order.dispatch）。
    const resourceKey = permission.key.split(".").slice(0, -1).join(".");
    const next = new Set(granted);
    if (permission.action === "view") {
      if (checked) {
        next.add(permission.key);
      } else {
        // 取消查看时同时取消该行全部操作（§3.6 勾选规则）。
        for (const action of ACTION_ORDER) next.delete(`${resourceKey}.${action}`);
      }
    } else if (checked) {
      next.add(permission.key);
      // 勾选任意操作时自动勾选查看；该资源未提供可授予的查看权限时不补（如销售人分配只开放编辑）。
      if (canAutoGrantView) next.add(`${resourceKey}.view`);
    } else {
      next.delete(permission.key);
    }
    onChange([...next]);
  }

  return (
    <div className="overflow-x-auto">
      <table
        aria-label="功能权限矩阵"
        className="w-full min-w-[768px] table-fixed border-collapse text-left"
      >
        <colgroup>
          <col className="w-[368px]" />
          {ACTION_ORDER.map((action) => (
            <col key={action} className="w-20" />
          ))}
        </colgroup>
        <thead>
          <tr className="h-12 bg-surface-raised">
            <th scope="col" className="px-5 text-[12px] font-semibold text-muted-foreground">
              功能模块
            </th>
            {ACTION_HEADERS.map((label) => (
              <th
                key={label}
                scope="col"
                className="text-center text-[12px] font-semibold text-muted-foreground"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <React.Fragment key={group.key}>
              <tr className="h-8 bg-background">
                <th
                  scope="colgroup"
                  colSpan={6}
                  className="px-5 text-left text-[12px] font-bold tracking-[0.08em] text-muted-foreground"
                >
                  {group.name}
                  <span className="ml-2 text-[12px] font-normal text-text-faint">
                    {group.resources.length} 项
                  </span>
                </th>
              </tr>
              {group.resources.map((resource) => (
                <MatrixRow
                  key={resource.resource}
                  resource={resource}
                  granted={granted}
                  readOnly={readOnly}
                  disabled={disabled}
                  onToggle={toggle}
                />
              ))}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MatrixRow({
  resource,
  granted,
  readOnly,
  disabled,
  onToggle,
}: {
  resource: PermissionResource;
  granted: Set<string>;
  readOnly: boolean;
  disabled: boolean;
  onToggle: (
    permission: PermissionDefinition,
    checked: boolean,
    canAutoGrantView: boolean,
  ) => void;
}) {
  const viewPermission = resource.permissions.find((permission) => permission.action === "view");
  const canAutoGrantView = Boolean(viewPermission?.applicable);
  const hasWritableAction = resource.permissions.some(
    (permission) => permission.action !== "view" && permission.applicable,
  );
  const hasApplicable = resource.permissions.some((permission) => permission.applicable);

  return (
    <tr className="h-10 border-t border-divider-users">
      <td className="px-5 text-xs text-foreground">
        <span className="inline-flex items-center gap-2">
          {resource.name}
          {!hasWritableAction ? (
            <span className="text-[12px] text-text-faint">
              {hasApplicable ? "只读" : "无权限"}
            </span>
          ) : null}
        </span>
      </td>
      {ACTION_ORDER.map((action) => {
        const permission = resource.permissions.find((item) => item.action === action);
        if (!permission) {
          return <td key={action} className="text-center" />;
        }
        return (
          <td key={action} className="text-center">
            <input
              type="checkbox"
              aria-label={`${resource.name} ${permission.action_label}`}
              checked={permission.applicable ? granted.has(permission.key) : false}
              disabled={readOnly || disabled || !permission.applicable}
              title={permission.applicable ? undefined : "该功能不支持此操作"}
              onChange={(event) =>
                onToggle(permission, event.target.checked, canAutoGrantView)
              }
              className={cn(
                "size-4 rounded-[4px] border-input accent-primary",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                readOnly || disabled || !permission.applicable
                  ? "cursor-not-allowed"
                  : "cursor-pointer",
                !permission.applicable && "opacity-30",
              )}
            />
          </td>
        );
      })}
    </tr>
  );
}
