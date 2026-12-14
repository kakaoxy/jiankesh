"use client";

import { Plus, Trash2 } from "lucide-react";
import type {
  FieldArrayWithId,
  UseFieldArrayAppend,
  UseFieldArrayRemove,
  UseFormReturn,
} from "react-hook-form";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input } from "@/components/custom/form-controls";
import type { PolicyFormValues } from "@/lib/validation/bank";

const RATE_FIELDS = [
  ["pub_rate", "对公", "tier-pub"],
  ["pri_rate", "对私", "tier-pri"],
  ["sub_rate", "补贴", "tier-sub"],
] as const;

const COMPANY_FIELDS = [
  ["company_pub_rate", "对公", "tier-company-pub"],
  ["company_pri_rate", "对私", "tier-company-pri"],
  ["company_sub_rate", "补贴", "tier-company-sub"],
] as const;

export function PolicyTierEditor({
  form,
  fields,
  append,
  remove,
}: {
  form: UseFormReturn<PolicyFormValues>;
  fields: FieldArrayWithId<PolicyFormValues, "rate_tiers", "id">[];
  append: UseFieldArrayAppend<PolicyFormValues, "rate_tiers">;
  remove: UseFieldArrayRemove;
}) {
  const errors = form.formState.errors;
  // 解析器会把字段数组级的 issue 挂在 `rate_tiers.root`（zodResolver + useFieldArray），
  // 只读 `rate_tiers.message` 会让「递增 / 最多 20 档」这类校验静默拦截提交。
  const arrayError =
    errors.rate_tiers?.root?.message ?? errors.rate_tiers?.message ?? null;

  function addTier() {
    const previous = form.getValues("rate_tiers");
    const lastAmount = previous.at(-1)?.min_amount_wan;
    append({
      min_amount_wan: lastAmount ? String(Number(lastAmount) + 100) : "0",
      pub_rate: "",
      pri_rate: "",
      sub_rate: "",
      company_pub_rate: "",
      company_pri_rate: "",
      company_sub_rate: "",
    });
  }

  return (
    <div className="flex flex-col gap-2.5">
      {fields.map((field, index) => (
        <div
          key={field.id}
          className="rounded-[6px] border border-divider-users bg-surface-raised px-3 py-2.5"
        >
          <div className="mb-2 flex items-center gap-2">
            <span className="rounded-[4px] bg-primary-soft px-1.5 py-px text-[12px] font-semibold text-primary-text">
              档位 {index + 1}
            </span>
            <div className="relative w-[150px]">
              <Input
                id={`tier-min-${index}`}
                inputMode="decimal"
                placeholder="0"
                aria-label={`档位 ${index + 1} 按揭金额下限（万元）`}
                aria-invalid={Boolean(errors.rate_tiers?.[index]?.min_amount_wan)}
                className="h-8 pr-12 tabular-nums"
                {...form.register(`rate_tiers.${index}.min_amount_wan`)}
              />
              <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[12px] text-text-faint">
                万及以上
              </span>
            </div>
            <span className="text-[12px] text-text-faint">
              {index === 0 ? "首档下限可为 0，低于首档不适用" : "边界金额归较高档"}
            </span>
            <button
              type="button"
              onClick={() => remove(index)}
              disabled={fields.length <= 1}
              aria-label={`删除档位 ${index + 1}`}
              className="ml-auto inline-flex size-6 items-center justify-center rounded-[4px] text-text-faint transition-colors hover:bg-secondary hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
          {errors.rate_tiers?.[index]?.min_amount_wan ? (
            <p role="alert" className="mb-1 text-[12px] text-destructive">
              {errors.rate_tiers[index]?.min_amount_wan?.message}
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-3 w-[2px] rounded-full bg-primary" />
              <span className="text-[12px] font-semibold text-primary-text">员工端 · 给销售</span>
              <span className="text-[12px] text-text-faint">按千分之计提，与公司端独立</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {RATE_FIELDS.map(([name, label, id]) => (
                <Field
                  key={name}
                  label={label}
                  htmlFor={`${id}-${index}`}
                  error={errors.rate_tiers?.[index]?.[name]?.message}
                >
                  <div className="relative">
                    <Input
                      id={`${id}-${index}`}
                      inputMode="decimal"
                      placeholder="未提供"
                      className="h-8 pr-6 tabular-nums"
                      aria-invalid={Boolean(errors.rate_tiers?.[index]?.[name])}
                      {...form.register(`rate_tiers.${index}.${name}`)}
                    />
                    <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[12px] text-text-faint">
                      ‰
                    </span>
                  </div>
                </Field>
              ))}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span aria-hidden="true" className="h-3 w-[2px] rounded-full bg-status-production-foreground/70" />
              <span className="text-[12px] font-semibold text-status-production-foreground">公司端 · 银行结算</span>
              <span className="text-[12px] text-text-faint">可只填其中一端</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {COMPANY_FIELDS.map(([name, label, id]) => (
                <Field
                  key={name}
                  label={label}
                  htmlFor={`${id}-${index}`}
                  error={errors.rate_tiers?.[index]?.[name]?.message}
                >
                  <div className="relative">
                    <Input
                      id={`${id}-${index}`}
                      inputMode="decimal"
                      placeholder="未提供"
                      className="h-8 pr-6 tabular-nums"
                      aria-invalid={Boolean(errors.rate_tiers?.[index]?.[name])}
                      {...form.register(`rate_tiers.${index}.${name}`)}
                    />
                    <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[12px] text-text-faint">
                      ‰
                    </span>
                  </div>
                </Field>
              ))}
            </div>
          </div>
        </div>
      ))}

      <div className="flex items-center gap-2">
        <ActionButton
          type="button"
          variant="secondary"
          onClick={addTier}
          disabled={fields.length >= 20}
        >
          <Plus aria-hidden="true" />
          添加档位
        </ActionButton>
        <span className="text-[12px] text-text-faint">
          最多 20 档；员工端与公司端各自随档位留档。
        </span>
      </div>
      {arrayError ? (
        <p role="alert" className="text-[12px] text-destructive">
          {arrayError}
        </p>
      ) : null}
    </div>
  );
}
