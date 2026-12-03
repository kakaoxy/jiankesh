"use client";

import { Check } from "lucide-react";

import type { DataScope } from "@/lib/api/roles";
import { SCOPE_OPTIONS } from "@/lib/validation/role";
import { cn } from "@/lib/utils";

export function ScopeTab({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (next: DataScope) => void;
}) {
  return (
    <div className="px-5 py-4">
      <div
        role="radiogroup"
        aria-label="数据范围"
        className="grid grid-cols-2 gap-[10px] max-[960px]:grid-cols-1"
      >
        {SCOPE_OPTIONS.map((option) => {
          const selected = option.value === value;
          return (
            <label
              key={option.value}
              className={cn(
                "relative flex cursor-pointer items-start gap-[10px] rounded-[8px] border bg-card px-[14px] py-[14px] transition-colors",
                selected ? "border-primary bg-primary-soft" : "border-border hover:bg-surface-raised",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <input
                type="radio"
                name="data-scope"
                value={option.value}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(option.value as DataScope)}
                aria-label={option.label}
                className="mt-[1px] size-4 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-foreground">{option.label}</span>
                <span className="mt-[3px] block text-[10.5px] leading-[1.6] text-muted-foreground">
                  {option.description}
                </span>
              </span>
              {selected ? (
                <Check aria-hidden="true" className="mt-[1px] size-[14px] shrink-0 text-primary" strokeWidth={2.4} />
              ) : null}
            </label>
          );
        })}
      </div>

      <div className="mt-3 rounded-[8px] bg-background px-3 py-3">
        <p className="m-0 text-[11px] leading-[1.6] text-muted-foreground">
          数据范围与功能权限取交集；用户多角色时取并集。
        </p>
      </div>
    </div>
  );
}
