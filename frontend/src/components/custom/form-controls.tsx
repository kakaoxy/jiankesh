"use client";

import * as React from "react";
import { Search, X } from "lucide-react";

import { cn } from "@/lib/utils";

const controlBase =
  "w-full rounded-[6px] border border-input bg-card text-xs text-foreground placeholder:text-text-faint transition-colors hover:border-border-hover focus:border-primary focus:ring-[3px] focus:ring-primary/12 focus:outline-none aria-invalid:border-destructive aria-invalid:hover:border-destructive aria-invalid:focus:border-destructive disabled:cursor-not-allowed disabled:border-border disabled:bg-secondary disabled:text-text-faint";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { controlSize?: "form" | "filter" }
>(({ className, controlSize = "form", ...props }, ref) => (
  <input
    ref={ref}
    className={cn(controlBase, controlSize === "form" ? "h-[38px] px-[11px]" : "h-[34px] px-[10px]", className)}
    {...props}
  />
));
Input.displayName = "Input";

export function SearchInput({
  value,
  onChange,
  onClear,
  placeholder,
  className,
  label,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onClear?: () => void;
  label: string;
}) {
  return (
    <div
      className={cn(
        "flex h-[34px] items-center gap-2 rounded-[6px] border border-input bg-card px-[10px] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/12",
        className,
      )}
    >
      <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.9} />
      <input
        aria-label={label}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs text-foreground outline-none placeholder:text-text-faint"
        {...props}
      />
      {value ? (
        <button
          type="button"
          aria-label="清空搜索"
          onClick={onClear}
          className="flex size-4 items-center justify-center rounded-full text-text-faint hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { controlSize?: "form" | "filter" }
>(({ className, controlSize = "filter", children, ...props }, ref) => (
  <div className={cn("relative", controlSize === "form" ? "h-[38px]" : "h-[34px]")}>
    <select
      ref={ref}
      className={cn(
        controlBase,
        "cursor-pointer appearance-none pr-[30px] pl-[11px]",
        controlSize === "form" ? "h-[38px]" : "h-[34px]",
        className,
      )}
      {...props}
    >
      {children}
    </select>
    <svg
      aria-hidden="true"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="pointer-events-none absolute top-[10px] right-[10px] text-muted-foreground"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  </div>
));
Select.displayName = "Select";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(controlBase, "min-h-[72px] resize-y px-[11px] py-2 leading-[1.5]", className)}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export const Checkbox = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    type="checkbox"
    className={cn(
      "size-4 shrink-0 cursor-pointer rounded-[3px] border-input accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-30",
      className,
    )}
    {...props}
  />
));
Checkbox.displayName = "Checkbox";

export const Radio = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    type="radio"
    className={cn(
      "size-4 shrink-0 cursor-pointer border-input accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
      className,
    )}
    {...props}
  />
));
Radio.displayName = "Radio";

export function Switch({
  checked,
  onCheckedChange,
  label,
  id,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45",
        checked ? "bg-primary" : "bg-input",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute left-[2px] size-[18px] rounded-full bg-white shadow-sm transition-transform",
          checked ? "translate-x-4" : "translate-x-0",
        )}
      />
    </button>
  );
}

export function Field({
  label,
  htmlFor,
  required,
  error,
  description,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  error?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-[6px]", className)}>
      <label htmlFor={htmlFor} className="text-xs font-semibold text-foreground">
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-[2px] text-primary">
            *
          </span>
        ) : null}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      ) : description ? (
        <p id={`${htmlFor}-description`} className="text-[11px] text-muted-foreground">
          {description}
        </p>
      ) : null}
    </div>
  );
}
