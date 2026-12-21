"use client";

import * as React from "react";
import { AlertCircle, Info, TriangleAlert } from "lucide-react";

import { amountError, fmtAmount, upperAmount, wanToYuan } from "@/lib/contract-tool/amount.ts";

export function FieldError({ id, message }: { id?: string; message: string }) {
  return (
    <p className="ct-f-err" id={id}>
      <AlertCircle aria-hidden="true" strokeWidth={2} />
      <span>{message}</span>
    </p>
  );
}

export function ErrorBanner({ children }: { children: React.ReactNode }) {
  return (
    <div className="ct-err-banner" role="alert">
      <AlertCircle aria-hidden="true" strokeWidth={1.9} />
      <span>{children}</span>
    </div>
  );
}

export function InlineNote({
  children,
  tone = "info",
}: {
  children: React.ReactNode;
  tone?: "info" | "warn";
}) {
  return (
    <div className={tone === "warn" ? "ct-inline-note ct-warn" : "ct-inline-note"}>
      {tone === "warn" ? (
        <TriangleAlert aria-hidden="true" strokeWidth={1.75} />
      ) : (
        <Info aria-hidden="true" strokeWidth={1.75} />
      )}
      <span>{children}</span>
    </div>
  );
}

export type Option<T> = { value: T; label: string };

/** 选项按钮组：真实 button + aria-pressed；错误时组容器描边变红（选中项仍保持红描边）。 */
export function OptionGroup<T extends string | number | boolean>({
  labelId,
  options,
  value,
  onChange,
  invalid = false,
  errorId,
}: {
  labelId: string;
  options: Option<T>[];
  value: T | null;
  onChange: (value: T) => void;
  invalid?: boolean;
  errorId?: string;
}) {
  return (
    <div
      className={invalid ? "ct-opts ct-invalid" : "ct-opts"}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={invalid ? errorId : undefined}
    >
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          className={value === o.value ? "ct-opt ct-on" : "ct-opt"}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          <span className="ct-dot" aria-hidden="true" />
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function AmountField({
  id,
  fieldKey,
  label,
  value,
  onChange,
  error,
}: {
  id: string;
  fieldKey: string;
  label: string;
  value: string;
  onChange: (raw: string) => void;
  error?: string;
}) {
  const shownUpper = value && !amountError(value) ? upperAmount(wanToYuan(value)) : "";
  const desc = `${id}-upper` + (error ? ` ${id}-error` : "");
  return (
    <div className="ct-field" data-field={fieldKey}>
      <label className="ct-f-label" htmlFor={id}>
        {label}
        <span className="ct-req" aria-hidden="true">
          *
        </span>
      </label>
      <div className={error ? "ct-input-wrap ct-amount ct-invalid" : "ct-input-wrap ct-amount"}>
        <span className="ct-prefix" aria-hidden="true">
          ¥
        </span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={fmtAmount(value)}
          onChange={(e) => onChange(e.target.value)}
          aria-required="true"
          aria-invalid={error ? true : undefined}
          aria-describedby={desc}
        />
        <span className="ct-suffix">万元</span>
      </div>
      <p className="ct-upper" id={`${id}-upper`}>
        {shownUpper ? (
          <>
            <span>大写：</span>
            <b>{shownUpper}</b>
          </>
        ) : (
          <span className="ct-upper-empty">大写将自动生成</span>
        )}
      </p>
      {error ? <FieldError id={`${id}-error`} message={error} /> : null}
    </div>
  );
}

export function TextField({
  id,
  fieldKey,
  label,
  value,
  onChange,
  help,
  error,
  placeholder,
  disabled = false,
}: {
  id: string;
  fieldKey: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  help?: string;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const desc = [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return (
    <div className="ct-field" data-field={fieldKey}>
      <label className="ct-f-label" htmlFor={id}>
        {label}
        <span className="ct-req" aria-hidden="true">
          *
        </span>
      </label>
      <div className={error ? "ct-input-wrap ct-invalid" + (disabled ? " ct-disabled" : "") : "ct-input-wrap" + (disabled ? " ct-disabled" : "")}>
        <input
          id={id}
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          aria-required="true"
          aria-invalid={error ? true : undefined}
          aria-describedby={desc || undefined}
        />
      </div>
      {help ? (
        <p className="ct-f-help" id={`${id}-help`}>
          {help}
        </p>
      ) : null}
      {error ? <FieldError id={`${id}-error`} message={error} /> : null}
    </div>
  );
}
