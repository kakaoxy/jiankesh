"use client";

import type { ReactNode } from "react";

import { Field, Input, Select } from "@/components/custom/form-controls";
import { AGENCIES, SUPERVISIONS } from "@/lib/orders/options";
import type { Supervision } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

export type SupervisionPatch = {
  // 控件只会写回具体选项；空值仅用于签单页初始未选展示，不通过 patch 清空。
  supervision?: Supervision;
  agency?: string;
  agencyName?: string;
};

type Props = {
  idPrefix: string;
  supervision: Supervision | "";
  agency: string;
  agencyName?: string;
  error?: { supervision?: string; agency?: string };
  onChange: (patch: SupervisionPatch) => void;
  /**
   * 是否显示必填红星：报单/派单后端为选填，不传 required；签单确认监管必填，传 required。
   * 两处语义不同，勿为“统一”给报单/派单补 required。
   */
  required?: boolean;
  allowOther?: boolean;
  /** 可选项；报单/派单默认含“暂不确定”，签单确认传入不含该项的集合。 */
  options?: readonly Supervision[];
  otherValue?: string;
  otherLabel?: string;
  hint?: ReactNode;
  emptyHint?: ReactNode;
};

const OTHER_AGENCY = "其他";

/**
 * 监管情况 / 监管机构 / 其他机构名称的全流程统一控件。
 * 报单、派单、签单确认共用，id 由 idPrefix 区分。
 */
export function SupervisionField({
  idPrefix,
  supervision,
  agency,
  agencyName = "",
  error,
  onChange,
  required = false,
  allowOther = true,
  options = SUPERVISIONS,
  otherValue = OTHER_AGENCY,
  otherLabel = "其他机构",
  hint,
  emptyHint,
}: Props) {
  const needsAgency = supervision === "纯监管" || supervision === "带押过户";
  const isOther = agency === otherValue;
  const footer = needsAgency ? hint : (emptyHint ?? hint);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-[6px]">
          <span className="text-xs font-semibold text-foreground">
            监管情况
            {required ? (
              <span aria-hidden="true" className="ml-[2px] text-primary">
                *
              </span>
            ) : null}
          </span>
          <div
            id={`${idPrefix}-supervision`}
            tabIndex={-1}
            className="flex h-9 w-full max-w-[400px] gap-0.5 rounded-[7px] border border-[#d9d3cc] bg-[#f7f4f1] p-0.5 focus-visible:outline-2 focus-visible:outline-primary-focus"
            role="radiogroup"
            aria-label="监管情况"
            aria-describedby={error?.supervision ? `${idPrefix}-supervision-error` : undefined}
          >
            {options.map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={supervision === item}
                onClick={() => {
                  const needsAgencyNext = item === "纯监管" || item === "带押过户";
                  onChange({
                    supervision: item,
                    ...(needsAgencyNext ? {} : { agency: "", agencyName: "" }),
                  });
                }}
                className={cn(
                  "h-8 flex-1 rounded-[5px] border border-transparent px-2 text-[10px] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary-focus",
                  supervision === item
                    ? "border-primary-border bg-card font-semibold text-primary-text"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item}
              </button>
            ))}
          </div>
          {error?.supervision ? (
            <p id={`${idPrefix}-supervision-error`} role="alert" className="text-[11px] text-destructive">
              {error.supervision}
            </p>
          ) : null}
        </div>

        {needsAgency ? (
          <Field
            label="监管机构"
            htmlFor={`${idPrefix}-agency`}
            required
            error={isOther ? undefined : error?.agency}
          >
            <Select
              id={`${idPrefix}-agency`}
              controlSize="form"
              value={agency}
              onChange={(event) => {
                const value = event.target.value;
                onChange({
                  agency: value,
                  ...(value !== otherValue ? { agencyName: "" } : {}),
                });
              }}
              aria-invalid={Boolean(error?.agency) && !isOther}
            >
              <option value="">请选择</option>
              {AGENCIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
              {allowOther ? <option value={otherValue}>{otherLabel}</option> : null}
            </Select>
          </Field>
        ) : null}
      </div>

      {needsAgency && isOther ? (
        <Field
          label="机构名称"
          htmlFor={`${idPrefix}-agency-name`}
          required
          error={error?.agency}
        >
          <Input
            id={`${idPrefix}-agency-name`}
            value={agencyName}
            onChange={(event) => onChange({ agencyName: event.target.value })}
            placeholder="填写监管机构全称"
            aria-invalid={Boolean(error?.agency)}
          />
        </Field>
      ) : null}

      {footer ? <p className="text-[9.5px] leading-[1.5] text-muted-foreground">{footer}</p> : null}
    </div>
  );
}
