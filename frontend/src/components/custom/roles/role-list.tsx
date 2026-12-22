"use client";

import * as React from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  CreditCard,
  Database,
  FilePenLine,
  Info,
  Plus,
  Shield,
  ShieldCheck,
  Users,
} from "lucide-react";

import { SCOPE_MODEL_OPTIONS } from "@/lib/validation/role";
import type { RoleSummary } from "@/lib/api/roles";
import { cn } from "@/lib/utils";

/** 内置角色的图标与配色固定（阶段 4 §3.3）；自定义角色用中性通用图标。 */
const ROLE_ICONS: Record<string, { icon: React.ElementType; className: string }> = {
  admin: { icon: ShieldCheck, className: "bg-primary-soft-strong text-primary-text" },
  operations: { icon: ArrowLeftRight, className: "bg-primary text-primary-foreground" },
  finance: { icon: CreditCard, className: "bg-status-integrated text-status-integrated-foreground" },
  sales: { icon: Users, className: "bg-surface-soft text-foreground" },
  contract_signer: {
    icon: FilePenLine,
    className: "bg-status-production text-status-production-foreground",
  },
};

function roleIcon(role: RoleSummary) {
  return ROLE_ICONS[role.code] ?? { icon: Shield, className: "bg-surface text-foreground" };
}

export function RoleList({
  roles,
  roleCount,
  memberTotal,
  selectedId,
  canCreate,
  onSelect,
  onCreate,
}: {
  roles: RoleSummary[];
  roleCount: number;
  memberTotal: number;
  selectedId: number | null;
  canCreate: boolean;
  onSelect: (role: RoleSummary) => void;
  onCreate: () => void;
}) {
  const selectedRef = React.useRef<HTMLButtonElement>(null);

  // 当前选中角色自动滚入可视区（§3.3）。
  React.useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  return (
    <div className="flex flex-col gap-4">
      <section className="overflow-hidden rounded-[12px] border border-border bg-card shadow-subtle">
        <div className="flex items-center justify-between px-4 pt-4 pb-[10px]">
          <div>
            <h2 className="m-0 text-[14px] font-bold text-foreground">角色</h2>
            <p className="mt-[3px] mb-0 text-[12px] text-text-faint">
              {roleCount} 个角色 · {memberTotal} 名成员
            </p>
          </div>
          {canCreate ? (
            <button
              type="button"
              aria-label="新建角色"
              onClick={onCreate}
              className="flex size-7 items-center justify-center rounded-[6px] border border-border bg-card text-muted-foreground hover:border-border-hover hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              <Plus aria-hidden="true" className="size-3.5" strokeWidth={1.9} />
            </button>
          ) : null}
        </div>

        <div className="max-h-[420px] overflow-y-auto px-2 pb-2">
          {roles.length === 0 ? (
            <p className="m-0 px-2 py-6 text-center text-[13px] text-muted-foreground">
              角色数据缺失，请联系管理员
            </p>
          ) : (
            roles.map((role) => {
              const selected = role.id === selectedId;
              const { icon: Icon, className: iconClass } = roleIcon(role);
              return (
                <button
                  key={role.id}
                  ref={selected ? selectedRef : undefined}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(role)}
                  className={cn(
                    "mb-1 flex w-full items-start gap-[10px] rounded-[8px] border px-[10px] py-3 text-left transition-colors last:mb-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                    selected
                      ? "border-primary bg-primary-soft"
                      : "border-transparent hover:bg-surface-raised",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-[30px] shrink-0 items-center justify-center rounded-[8px]",
                      iconClass,
                    )}
                  >
                    <Icon className="size-[15px]" strokeWidth={1.8} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-[6px]">
                      <span
                        className={cn(
                          "text-[13px] text-foreground",
                          selected ? "font-bold" : "font-semibold",
                        )}
                      >
                        {role.name}
                      </span>
                      <span className="rounded-full border border-border px-[5px] py-[1px] text-[12px] font-semibold text-muted-foreground">
                        {role.is_builtin ? "内置" : "自定义"}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "mt-[2px] block text-[12px] leading-[1.5]",
                        selected ? "text-muted-foreground" : "text-text-faint",
                      )}
                    >
                      {role.description ?? "暂无描述"}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 pt-[1px]">
                    <span
                      className={cn(
                        "text-[12px]",
                        selected ? "font-semibold text-primary-text" : "text-text-faint",
                      )}
                    >
                      {role.member_count} 人
                    </span>
                    {selected ? (
                      <CheckCircle2
                        aria-label="已选中"
                        className="size-[13px] text-primary"
                        strokeWidth={2}
                      />
                    ) : null}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {canCreate ? (
          <div className="px-4 pt-[10px] pb-4">
            <button
              type="button"
              onClick={onCreate}
              className="flex h-9 w-full items-center justify-center gap-[6px] rounded-[8px] border border-dashed border-input bg-background text-[13px] font-semibold text-muted-foreground hover:border-border-hover hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              <Plus aria-hidden="true" className="size-[13px]" strokeWidth={1.9} />
              新建角色
            </button>
          </div>
        ) : null}
      </section>

      <section className="rounded-[12px] border border-border bg-card p-4 shadow-subtle">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="flex size-[26px] items-center justify-center rounded-[8px] bg-surface text-foreground"
          >
            <Database className="size-[14px]" strokeWidth={1.8} />
          </span>
          <h2 className="m-0 text-[14px] font-bold text-foreground">数据范围模型</h2>
        </div>
        <p className="mt-2 mb-3 text-[12px] leading-[1.6] text-text-faint">
          功能权限与数据范围取交集；一人多角色时按并集计算。
        </p>
        <div className="flex flex-col gap-[10px]">
          {SCOPE_MODEL_OPTIONS.map((option, index) => (
            <label key={option.label} className="flex cursor-default items-start gap-2">
              <input
                type="radio"
                name="scope-model"
                checked={index === 0}
                readOnly
                aria-disabled="true"
                tabIndex={-1}
                className="mt-[2px] size-3.5 shrink-0 cursor-default border-input accent-primary"
              />
              <span>
                <span className="block text-[13px] font-semibold text-foreground">
                  {option.label}
                </span>
                <span className="mt-[1px] block text-[12px] text-text-faint">
                  {option.description}
                </span>
              </span>
            </label>
          ))}
        </div>
        <div className="mt-[14px] flex gap-[7px] border-t border-divider-soft pt-3">
          <Info
            aria-hidden="true"
            className="mt-[1px] size-[13px] shrink-0 text-muted-foreground"
            strokeWidth={1.8}
          />
          <p className="m-0 text-[12px] leading-[1.6] text-muted-foreground">
            支行全称、政策、信贷员与单量仅跟单、财务、管理员可见。
            <br />
            以上为模型说明，实际配置见右侧数据范围页签。
          </p>
        </div>
      </section>
    </div>
  );
}
