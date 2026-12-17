"use client";

import type { ReactNode } from "react";

import { Field, Input, Select } from "@/components/custom/form-controls";
import { cn } from "@/lib/utils";
import type { AgentOption, StoreOption } from "@/lib/orders/store-options";

import { StoreCombobox } from "./new-order-store-combobox";

export type SegmentOption = { value: string; label?: string; disabled?: boolean };

export function Segment({
  options,
  value,
  onChange,
  id,
  ariaLabel,
  className,
}: {
  options: readonly string[] | readonly SegmentOption[];
  value: string;
  onChange: (value: string) => void;
  id?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const items = options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option,
  );
  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("flex rounded-[8px] bg-surface-hover p-0.5", className)}
    >
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={item.disabled}
            onClick={() => onChange(item.value)}
            className={cn(
              "h-8 flex-1 rounded-[6px] px-2 text-[12px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-60",
              selected
                ? "border border-primary-border bg-card font-semibold text-primary-text"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label ?? item.value}
          </button>
        );
      })}
    </div>
  );
}

export function MoneyField({
  id,
  label,
  value,
  onChange,
  error,
  required = false,
  description,
  placeholder,
  unit = "万",
  suffix = true,
  min = 0,
  step,
  allowNegative = false,
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  description?: string;
  placeholder?: string;
  unit?: string;
  suffix?: boolean;
  min?: number;
  step?: number | string;
  allowNegative?: boolean;
  disabled?: boolean;
}) {
  return (
    <Field label={label} htmlFor={id} required={required} error={error} description={description}>
      <div className="flex items-stretch">
        <Input
          id={id}
          type="number"
          min={allowNegative ? undefined : min}
          step={step}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={suffix ? "rounded-r-none" : undefined}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          aria-required={required || undefined}
          disabled={disabled}
        />
        {suffix ? (
          <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-3 text-[13px] text-muted-foreground">
            {unit}
          </span>
        ) : null}
      </div>
    </Field>
  );
}

export function AddressField({
  id,
  label = "签单地址",
  value,
  onChange,
  error,
  required = false,
  maxLength = 200,
  placeholder,
  description,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  description?: string;
}) {
  return (
    <Field label={label} htmlFor={id} required={required} error={error} description={description}>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
      />
    </Field>
  );
}

export function StoreField({
  id,
  label = "签单门店",
  stores,
  value,
  onChange,
  error,
  required = false,
  description,
  disabled = false,
  clearable = true,
  emptyText,
  action,
}: {
  id: string;
  label?: string;
  stores: StoreOption[];
  value: number | null;
  onChange: (id: number | null, store?: StoreOption) => void;
  error?: string;
  required?: boolean;
  description?: string;
  disabled?: boolean;
  clearable?: boolean;
  emptyText?: string;
  action?: ReactNode;
}) {
  return (
    <Field label={label} htmlFor={id} required={required} error={error} description={description}>
      <div className="flex items-stretch gap-2">
        <div className="min-w-0 flex-1">
          <StoreCombobox
            id={id}
            stores={stores}
            value={value}
            onChange={onChange}
            disabled={disabled}
            invalid={Boolean(error)}
            clearable={clearable}
            emptyText={emptyText}
          />
        </div>
        {action}
      </div>
    </Field>
  );
}

export function AgentField({
  id,
  label = "对接经纪人",
  agents,
  value,
  onChange,
  error,
  required = false,
  description,
  placeholder = "请选择经纪人",
  allowEmpty = true,
  disabled = false,
  action,
}: {
  id: string;
  label?: string;
  agents: AgentOption[];
  value: number | null;
  onChange: (value: number | null) => void;
  error?: string;
  required?: boolean;
  description?: string;
  placeholder?: string;
  allowEmpty?: boolean;
  disabled?: boolean;
  action?: ReactNode;
}) {
  return (
    <Field label={label} htmlFor={id} required={required} error={error} description={description}>
      <div className="flex items-stretch gap-2">
        <div className="min-w-0 flex-1">
          <Select
            id={id}
            controlSize="form"
            value={value ?? ""}
            onChange={(event) => onChange(Number(event.target.value) || null)}
            aria-invalid={Boolean(error)}
            disabled={disabled}
          >
            {allowEmpty || !value ? <option value="">{placeholder}</option> : null}
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.phone ? `${agent.name} · ${agent.phone}` : agent.name}
              </option>
            ))}
          </Select>
        </div>
        {action}
      </div>
    </Field>
  );
}

export function SalesField({
  id,
  label = "销售人",
  options,
  value,
  onChange,
  error,
  description,
  required = false,
  allowEmpty = false,
  placeholder = "未指定销售人",
}: {
  id: string;
  label?: string;
  options: { id: number; name: string }[];
  value: number | null;
  onChange: (value: number | null) => void;
  error?: string;
  description?: string;
  required?: boolean;
  allowEmpty?: boolean;
  placeholder?: string;
}) {
  return (
    <Field label={label} htmlFor={id} required={required} error={error} description={description}>
      <Select
        id={id}
        controlSize="form"
        value={value ?? ""}
        onChange={(event) => onChange(Number(event.target.value) || null)}
        aria-invalid={Boolean(error)}
      >
        {allowEmpty || !value ? <option value="">{placeholder}</option> : null}
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}
