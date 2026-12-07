"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import { Input, Select } from "@/components/custom/form-controls";
import {
  AUDIT_RANGE_OPTIONS,
  diffInDays,
  rangeToDates,
  shanghaiDate,
  type AuditFilterValues,
  type RangeKey,
} from "@/lib/audit-filters";
import type { AuditOptions } from "@/lib/api/audit";

export type { AuditFilterValues, RangeKey } from "@/lib/audit-filters";
export { EMPTY_AUDIT_FILTERS, rangeToDates } from "@/lib/audit-filters";

/**
 * 筛选区（阶段 5 §3.4）：改动只落本地草稿，点「查询」或按 Enter 才写 URL 并请求。
 * 自定义范围校验：最大 180 天、结束不得早于开始；错误只提示不请求。
 */
export function AuditFilters({
  values,
  range,
  options,
  disabled,
  onSearch,
  onReset,
}: {
  values: AuditFilterValues;
  range: RangeKey;
  options: AuditOptions | null;
  disabled?: boolean;
  onSearch: (next: { values: AuditFilterValues; range: RangeKey }) => void;
  onReset: () => void;
}) {
  const [draft, setDraft] = React.useState(values);
  const [draftRange, setDraftRange] = React.useState<RangeKey>(range);
  const [error, setError] = React.useState<string | null>(null);

  // 外部（查询、重置、浏览器后退）改动条件时以「渲染期对比上一次值」的方式回填草稿，
  // 避免在 effect 里 setState 触发级联渲染。
  const [lastValues, setLastValues] = React.useState(values);
  const [lastRange, setLastRange] = React.useState<RangeKey>(range);
  if (values !== lastValues || range !== lastRange) {
    setLastValues(values);
    setLastRange(range);
    setDraft(values);
    setDraftRange(range);
    setError(null);
  }

  const patch = (key: keyof AuditFilterValues, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const submit = () => {
    const nextRange = draftRange;
    const dates =
      nextRange === "custom"
        ? { from: draft.from, to: draft.to }
        : rangeToDates(nextRange, shanghaiDate());
    if (nextRange === "custom") {
      if (!dates.from || !dates.to) {
        setError("请选择完整的开始与结束日期");
        return;
      }
      const span = diffInDays(dates.from, dates.to);
      if (span === null) {
        setError("日期格式不正确");
        return;
      }
      if (span < 0) {
        setError("结束日期不能早于开始日期");
        return;
      }
      if (span > 180) {
        setError("时间范围最多 180 天");
        return;
      }
    }
    setError(null);
    onSearch({
      range: nextRange,
      values: {
        ...draft,
        from: dates.from,
        to: dates.to,
      },
    });
  };

  const reset = () => {
    setError(null);
    onReset();
  };

  const actionOptions = React.useMemo(() => {
    if (!options) return [];
    const scoped = draft.module
      ? options.actions.filter((item) => item.module === draft.module)
      : options.actions;
    return scoped;
  }, [options, draft.module]);

  return (
    <div className="border-b border-divider-users px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="时间范围"
          value={draftRange}
          disabled={disabled}
          onChange={(event) => {
            const next = event.target.value as RangeKey;
            setDraftRange(next);
            if (next !== "custom") {
              const dates = rangeToDates(next, shanghaiDate());
              setDraft((current) => ({ ...current, ...dates }));
              setError(null);
            }
          }}
          className="min-w-[110px] flex-none text-[11.5px]"
        >
          {AUDIT_RANGE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Input
          aria-label="操作人"
          controlSize="filter"
          placeholder="操作人"
          maxLength={64}
          value={draft.operator}
          disabled={disabled}
          onChange={(event) => patch("operator", event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit();
          }}
          className="w-[132px] flex-none text-[11.5px]"
        />
        <Select
          aria-label="模块"
          value={draft.module}
          disabled={disabled}
          onChange={(event) => {
            const nextModule = event.target.value;
            setDraft((current) => ({ ...current, module: nextModule, action: "" }));
          }}
          className="min-w-[116px] flex-none text-[11.5px]"
        >
          <option value="">全部模块</option>
          {(options?.modules ?? []).map((module) => (
            <option key={module} value={module}>
              {module}
            </option>
          ))}
        </Select>
        <Select
          aria-label="动作"
          value={draft.action}
          disabled={disabled}
          onChange={(event) => patch("action", event.target.value)}
          className="min-w-[116px] flex-none text-[11.5px]"
        >
          <option value="">全部动作</option>
          {actionOptions.map((action) => (
            <option key={action.code} value={action.code}>
              {action.label}
            </option>
          ))}
        </Select>
        <Input
          aria-label="对象或订单号"
          controlSize="filter"
          placeholder="对象 / 订单号"
          maxLength={64}
          value={draft.object}
          disabled={disabled}
          onChange={(event) => patch("object", event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit();
          }}
          className="min-w-[150px] max-w-[240px] flex-1 text-[11.5px]"
        />
        <ActionButton size="sm" disabled={disabled} onClick={submit} className="text-[11.5px]">
          查询
        </ActionButton>
        <ActionButton
          size="sm"
          variant="secondary"
          disabled={disabled}
          onClick={reset}
          className="px-[11px] text-[11.5px]"
        >
          重置
        </ActionButton>
      </div>
      {draftRange === "custom" ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            aria-label="开始日期"
            type="date"
            controlSize="filter"
            value={draft.from}
            disabled={disabled}
            onChange={(event) => patch("from", event.target.value)}
            className="w-[140px] flex-none text-[11.5px]"
          />
          <span aria-hidden="true" className="text-[11px] text-text-faint">
            至
          </span>
          <Input
            aria-label="结束日期"
            type="date"
            controlSize="filter"
            value={draft.to}
            disabled={disabled}
            onChange={(event) => patch("to", event.target.value)}
            className="w-[140px] flex-none text-[11.5px]"
          />
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 mb-0 text-[11px] text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
