"use client";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input } from "@/components/custom/form-controls";

export function SalesAllocationPreview({
  percentInputId,
  percent,
  percentDescribedBy,
  percentError,
  remainder,
  previewPercent,
  primaryName,
  picked,
  generalError,
  hasSecond,
  submitting,
  onPercentChange,
  onRequestClear,
}: {
  percentInputId: string;
  percent: string;
  percentDescribedBy: string;
  percentError: string | undefined;
  remainder: string | null;
  previewPercent: string;
  primaryName: string;
  picked: { id: number; name: string } | null;
  generalError: string | undefined;
  hasSecond: boolean;
  submitting: boolean;
  onPercentChange: (value: string) => void;
  onRequestClear: () => void;
}) {
  return (
    <>
      <Field
        label="第二销售人贡献比例"
        htmlFor={percentInputId}
        required
        error={percentError}
        description="按百分数录入，最多 2 位小数，范围 0.01%–99.99%。"
      >
        <div className="flex">
          <Input
            id={percentInputId}
            inputMode="decimal"
            autoComplete="off"
            value={percent}
            placeholder="如 30 或 12.5"
            aria-required="true"
            aria-describedby={percentDescribedBy}
            aria-invalid={percentError ? true : undefined}
            onChange={(event) => onPercentChange(event.target.value)}
            className="rounded-r-none"
          />
          <span className="flex h-9 items-center rounded-r-[6px] border border-l-0 border-input bg-surface-group px-3 text-[13px] text-muted-foreground">
            %
          </span>
        </div>
      </Field>

      <div className="rounded-[8px] border border-border bg-surface-group px-3.5 py-3">
        <p className="text-[12px] text-muted-foreground">保存后的分配预览</p>
        <div className="mt-2 flex flex-col gap-1.5 text-[13px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-foreground">报单人 · {primaryName}（自动取剩余）</span>
            <span className="font-semibold tabular-nums">{remainder ? `${remainder}%` : "—"}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-foreground">第二销售人 · {picked?.name ?? "未选择"}</span>
            <span className="font-semibold tabular-nums">
              {picked ? `${previewPercent}%` : "—"}
            </span>
          </div>
        </div>
      </div>

      {generalError ? (
        <p role="alert" className="text-[13px] text-danger-deep">
          {generalError}
        </p>
      ) : null}

      {hasSecond ? (
        <div className="flex justify-end">
          <ActionButton
            variant="dangerText"
            size="sm"
            disabled={submitting}
            onClick={onRequestClear}
          >
            清除第二销售人
          </ActionButton>
        </div>
      ) : null}
    </>
  );
}
