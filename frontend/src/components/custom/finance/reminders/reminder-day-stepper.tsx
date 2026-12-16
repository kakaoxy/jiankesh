"use client";

import { Minus, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { sanitizeDaysInput } from "./reminder-days";

const STEP_BUTTON_CLASS =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-[6px] border border-input bg-card p-0 text-foreground transition-colors hover:border-border-hover hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-input disabled:hover:bg-card";

const DAY_INPUT_CLASS =
  "h-9 w-[58px] rounded-[6px] border border-input bg-surface-input px-1 text-center font-mono text-[16px] leading-[22px] font-semibold tabular-nums text-foreground outline-none focus:border-primary-focus focus:ring-2 focus:ring-primary-focus/20 disabled:cursor-not-allowed disabled:opacity-60";

export type DayStepperRowProps = {
  label: string;
  note: string;
  groupAriaLabel: string;
  minusAriaLabel: string;
  plusAriaLabel: string;
  inputAriaLabel: string;
  value: string;
  errorText?: string;
  errorId: string;
  onValueChange: (raw: string) => void;
  onStep: (delta: -1 | 1) => void;
  minusDisabled: boolean;
  plusDisabled: boolean;
  disabled: boolean;
};

/** 天数输入行：原生 input + −/+ 步进按钮，带 aria-label、行内错误与键盘焦点。 */
export function DayStepperRow({
  label,
  note,
  groupAriaLabel,
  minusAriaLabel,
  plusAriaLabel,
  inputAriaLabel,
  value,
  errorText,
  errorId,
  onValueChange,
  onStep,
  minusDisabled,
  plusDisabled,
  disabled,
}: DayStepperRowProps) {
  const invalid = Boolean(errorText);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <b className="block text-[13px] leading-[18px] font-semibold text-foreground">
            {label}
          </b>
          <span className="block text-[12px] leading-4 text-muted-foreground">{note}</span>
        </div>
        <div
          role="group"
          aria-label={groupAriaLabel}
          className="inline-flex items-center gap-1"
        >
          <button
            type="button"
            aria-label={minusAriaLabel}
            onClick={() => onStep(-1)}
            disabled={disabled || minusDisabled}
            className={STEP_BUTTON_CLASS}
          >
            <Minus aria-hidden="true" className="size-4" />
          </button>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={3}
            value={value}
            onChange={(event) => {
              const next = sanitizeDaysInput(event.target.value);
              // 当清洗结果与当前 state 相同（如已输入 60 后再敲字母）时 React 不会重渲染，
              // 这里同步回写 DOM，保证输入框始终只保留最多 3 位数字。
              if (event.target.value !== next) event.target.value = next;
              onValueChange(next);
            }}
            disabled={disabled}
            aria-label={inputAriaLabel}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
            className={cn(DAY_INPUT_CLASS, invalid && "border-destructive bg-danger-row")}
          />
          <button
            type="button"
            aria-label={plusAriaLabel}
            onClick={() => onStep(1)}
            disabled={disabled || plusDisabled}
            className={STEP_BUTTON_CLASS}
          >
            <Plus aria-hidden="true" className="size-4" />
          </button>
          <span className="ml-0.5 text-[14px] leading-5 text-muted-foreground">天</span>
        </div>
      </div>
      {invalid ? (
        <p
          id={errorId}
          role="alert"
          className="m-0 text-[12px] leading-[18px] font-semibold text-danger-deep"
        >
          {errorText}
        </p>
      ) : null}
    </div>
  );
}
