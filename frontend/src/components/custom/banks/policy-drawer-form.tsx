"use client";

import { ArrowUpRight, History } from "lucide-react";
import type {
  FieldArrayWithId,
  UseFieldArrayAppend,
  UseFieldArrayRemove,
  UseFormReturn,
} from "react-hook-form";

import { Field, Input, Switch, Textarea } from "@/components/custom/form-controls";
import { SectionTitle } from "@/components/custom/banks/drawer-parts";
import { PolicyTierEditor } from "@/components/custom/banks/policy-tier-editor";
import { formatDay } from "@/components/custom/banks/bank-utils";
import type { BranchDetailResponse, PolicyVersionResponse } from "@/lib/api/banks";
import type { PolicyFormValues, PolicyMode } from "@/lib/validation/bank";
import {
  MODE_OPTIONS,
  addDays,
  ratePreview,
  versionPeriod,
  versionSummary,
} from "@/components/custom/banks/policy-drawer-utils";

function PolicyModeField({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: PolicyMode;
  onChange: (mode: PolicyMode) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <label htmlFor={`${id}-amount`} className="text-[12px] font-semibold">
          {label}
        </label>
        <p className="mt-0.5 text-[12px] leading-relaxed text-text-faint">{hint}</p>
      </div>
      <div className="inline-flex overflow-hidden rounded-[6px] border border-border">
        {MODE_OPTIONS.map((option) => {
          const active = value === option.value;
          return (
            <button
              key={option.value}
              id={`${id}-${option.value}`}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(option.value)}
              className={[
                "border-r border-border px-2.5 py-1.5 text-[12px] last:border-r-0",
                active
                  ? "bg-primary-soft font-semibold text-primary-text"
                  : "bg-card text-muted-foreground hover:bg-secondary",
              ].join(" ")}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PolicyFormFields({
  form,
  tierFields,
  append,
  remove,
  tiered,
  onTieredChange,
  loading,
  loadError,
  versions,
  current,
  detail,
  nextVersionNo,
}: {
  form: UseFormReturn<PolicyFormValues>;
  tierFields: FieldArrayWithId<PolicyFormValues, "rate_tiers", "id">[];
  append: UseFieldArrayAppend<PolicyFormValues, "rate_tiers">;
  remove: UseFieldArrayRemove;
  tiered: boolean;
  onTieredChange: (checked: boolean) => void;
  loading: boolean;
  loadError: string | null;
  versions: PolicyVersionResponse[];
  current: PolicyVersionResponse | null;
  detail: BranchDetailResponse | null;
  nextVersionNo: number;
}) {
  const stageMode = form.watch("stage_mode");
  const specialMode = form.watch("special_mode");
  const tiers = form.watch("rate_tiers");
  const employeePreview = [
    ["对公", form.watch("pub_rate")],
    ["对私", form.watch("pri_rate")],
  ] as const;
  const companyPreview = [
    ["对公", form.watch("company_pub_rate")],
    ["对私", form.watch("company_pri_rate")],
    ["补贴", form.watch("company_sub_rate")],
  ] as const;

  return (
    <>
      <section>
        <SectionTitle index="01" title="返点（千分之）" hint="员工端与公司端独立，无此项留空" />
        <div className="mb-3 flex items-center justify-between gap-3 rounded-[6px] border border-divider-users bg-surface-raised px-3 py-2">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold">按按揭金额分档</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-text-faint">
              按签单金额匹配档位；与版本级返点二选一，名册显示各档最高。
            </p>
          </div>
          <Switch
            checked={tiered}
            onCheckedChange={onTieredChange}
            label="按按揭金额分档"
            disabled={loading || !!loadError}
          />
        </div>

        {tiered ? (
          <PolicyTierEditor
            form={form}
            fields={tierFields}
            append={append}
            remove={remove}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5">
                <span aria-hidden="true" className="h-3 w-[2px] rounded-full bg-primary" />
                <span className="text-[12px] font-semibold text-primary-text">员工端 · 给销售</span>
                <span className="text-[12px] text-text-faint">销售返佣按此计提</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    ["pub_rate", "对公返点", "pub-rate"],
                    ["pri_rate", "对私返点", "pri-rate"],
                  ] as const
                ).map(([name, label, id]) => (
                  <Field
                    key={name}
                    label={label}
                    htmlFor={id}
                    error={form.formState.errors[name]?.message}
                  >
                    <div className="relative">
                      <Input
                        id={id}
                        inputMode="decimal"
                        placeholder="未提供"
                        className="pr-7 tabular-nums"
                        aria-invalid={Boolean(form.formState.errors[name])}
                        {...form.register(name)}
                      />
                      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[12px] text-text-faint">
                        ‰
                      </span>
                    </div>
                  </Field>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-3 w-[2px] rounded-full bg-status-production-foreground/70"
                />
                <span className="text-[12px] font-semibold text-status-production-foreground">
                  公司端 · 银行结算给公司
                </span>
                <span className="text-[12px] text-text-faint">与员工端独立记账</span>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {(
                  [
                    ["company_pub_rate", "对公", "company-pub-rate"],
                    ["company_pri_rate", "对私", "company-pri-rate"],
                    ["company_sub_rate", "补贴", "company-sub-rate"],
                  ] as const
                ).map(([name, label, id]) => (
                  <Field
                    key={name}
                    label={label}
                    htmlFor={id}
                    error={form.formState.errors[name]?.message}
                  >
                    <div className="relative">
                      <Input
                        id={id}
                        inputMode="decimal"
                        placeholder="未提供"
                        className="pr-7 tabular-nums"
                        aria-invalid={Boolean(form.formState.errors[name])}
                        {...form.register(name)}
                      />
                      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[12px] text-text-faint">
                        ‰
                      </span>
                    </div>
                  </Field>
                ))}
              </div>
            </div>
          </div>
        )}

        {tiered ? (
          <div className="mt-3 rounded-[6px] bg-secondary px-2.5 py-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-muted-foreground">名册预览</span>
              <span className="text-muted-foreground">
                分 <strong className="text-primary-text">{tiers.length}</strong> 档 ·
                员工端/公司端分别显示各档最高
              </span>
              <span className="ml-auto text-text-faint">金额单位：万元</span>
            </div>
            <div className="mt-1 flex flex-col gap-0.5">
              {tiers.map((tier, index) => (
                <span key={index} className="truncate text-muted-foreground">
                  ≥{tier.min_amount_wan || "0"} 万：员工{" "}
                  <strong className="text-primary-text">{ratePreview(tier.pub_rate)}</strong> /{" "}
                  <strong className="text-primary-text">{ratePreview(tier.pri_rate)}</strong>
                  <span className="mx-1 text-text-faint">|</span>公司{" "}
                  <strong className="text-status-production-foreground">
                    {ratePreview(tier.company_pub_rate)}
                  </strong>{" "}
                  /{" "}
                  <strong className="text-status-production-foreground">
                    {ratePreview(tier.company_pri_rate)}
                  </strong>{" "}
                  /{" "}
                  <strong className="text-status-production-foreground">
                    {ratePreview(tier.company_sub_rate)}
                  </strong>
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-1 rounded-[6px] bg-secondary px-2.5 py-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-muted-foreground">名册预览 · 员工端</span>
              {employeePreview.map(([label, value]) => (
                <span key={label} className="text-muted-foreground">
                  {label}{" "}
                  <strong className={value ? "text-primary-text" : "text-text-faint"}>
                    {value ? `${Number(value).toFixed(1)}‰` : "—"}
                  </strong>
                </span>
              ))}
              <span className="ml-auto text-text-faint">保留 1 位小数</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-muted-foreground">名册预览 · 公司端</span>
              {companyPreview.map(([label, value]) => (
                <span key={label} className="text-muted-foreground">
                  {label}{" "}
                  <strong
                    className={value ? "text-status-production-foreground" : "text-text-faint"}
                  >
                    {value ? `${Number(value).toFixed(1)}‰` : "—"}
                  </strong>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section>
        <SectionTitle index="02" title="阶段性政策" hint="跟单人签单确认时勾选，写入订单快照" />
        <div className="flex flex-col gap-[14px]">
          <PolicyModeField
            id="stage-mode"
            label="结算方式"
            hint="按金额：固定元/单；按比例：按放款金额千分之。"
            value={stageMode}
            onChange={(mode) => {
              form.setValue("stage_mode", mode, { shouldDirty: true });
              if (mode === "none") form.setValue("stage_value", "");
            }}
          />
          {stageMode !== "none" ? (
            <>
              <Field
                label={stageMode === "amount" ? "奖励金额" : "返点比例"}
                htmlFor="stage-value"
                required
                error={form.formState.errors.stage_value?.message}
              >
                <div className="relative">
                  <Input
                    id="stage-value"
                    inputMode="decimal"
                    placeholder={stageMode === "amount" ? "如 500" : "如 0.5"}
                    className="pr-14 tabular-nums"
                    aria-invalid={Boolean(form.formState.errors.stage_value)}
                    {...form.register("stage_value")}
                  />
                  <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[12px] text-text-faint">
                    {stageMode === "amount" ? "元/单" : "‰"}
                  </span>
                </div>
              </Field>
              <Field
                label="适用说明"
                htmlFor="stage-note"
                error={form.formState.errors.stage_note?.message}
                description="选填，跟单人签单勾选时看到的条件"
              >
                <Textarea
                  id="stage-note"
                  rows={2}
                  placeholder="如：对公开卡且房东本人办理"
                  {...form.register("stage_note")}
                />
              </Field>
            </>
          ) : null}
        </div>
      </section>

      <section>
        <SectionTitle index="03" title="特别政策" hint="跨年/开门红等临时口径，可留空" />
        <div className="flex flex-col gap-[14px]">
          <PolicyModeField
            id="special-mode"
            label="结算方式"
            hint="按金额：固定元/单；按比例：按放款金额千分之。"
            value={specialMode}
            onChange={(mode) => {
              form.setValue("special_mode", mode, { shouldDirty: true });
              if (mode === "none") form.setValue("special_value", "");
            }}
          />
          {specialMode !== "none" ? (
            <>
              <Field
                label={specialMode === "amount" ? "奖励金额" : "返点比例"}
                htmlFor="special-value"
                required
                error={form.formState.errors.special_value?.message}
              >
                <div className="relative">
                  <Input
                    id="special-value"
                    inputMode="decimal"
                    placeholder={specialMode === "amount" ? "如 500" : "如 0.7"}
                    className="pr-14 tabular-nums"
                    aria-invalid={Boolean(form.formState.errors.special_value)}
                    {...form.register("special_value")}
                  />
                  <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[12px] text-text-faint">
                    {specialMode === "amount" ? "元/单" : "‰"}
                  </span>
                </div>
              </Field>
              <Field
                label="适用说明"
                htmlFor="special-note"
                error={form.formState.errors.special_note?.message}
                description="选填，例如：元旦后放款，按万 7 加计"
              >
                <Textarea
                  id="special-note"
                  rows={2}
                  placeholder="如：元旦后放款，按万 7 加计"
                  {...form.register("special_note")}
                />
              </Field>
            </>
          ) : null}
        </div>
      </section>

      <section>
        <SectionTitle index="04" title="生效时间与变更说明" hint="旧版前一日停止" />
        <div className="grid grid-cols-2 gap-3">
          <Field
            label={`V${nextVersionNo} 生效时间`}
            htmlFor="effective-from"
            required
            error={form.formState.errors.effective_from?.message}
            description={
              current
                ? `须晚于现行版本生效日 ${formatDay(current.effective_from)}；旧版于前一日停止，两版均留档。`
                : "该机构首版政策，生效后可继续发布新版本。"
            }
          >
            <Input
              id="effective-from"
              type="date"
              min={
                current
                  ? addDays(current.effective_from, 1)
                  : detail?.created_at?.slice(0, 10)
              }
              aria-invalid={Boolean(form.formState.errors.effective_from)}
              {...form.register("effective_from")}
            />
          </Field>
          <Field
            label="变更说明"
            htmlFor="change-note"
            error={form.formState.errors.change_note?.message}
            description="选填，记录本次调整原因，随版本留档"
          >
            <Input
              id="change-note"
              placeholder="如：补公司结算口径 / 新增特别政策"
              {...form.register("change_note")}
            />
          </Field>
        </div>
      </section>

      <section>
        <SectionTitle index="05" title="历史版本" hint={`共 ${versions.length} 版`} />
        {loading ? (
          <p className="py-3 text-[12px] text-muted-foreground">正在加载版本记录…</p>
        ) : versions.length === 0 ? (
          <p className="py-3 text-[12px] text-muted-foreground">尚无历史版本，本次发布为 V1。</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {versions.slice(0, 4).map((version) => (
              <li
                key={version.id}
                className="flex items-center gap-2 rounded-[6px] border border-divider-users px-2.5 py-1.5 text-[12px]"
              >
                <span className="w-7 font-bold text-primary-text">V{version.version_no}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {versionPeriod(version)} · {versionSummary(version)}
                </span>
                <span
                  className={
                    version.status === "effective"
                      ? "shrink-0 rounded-[4px] bg-status-production px-1.5 py-px text-status-production-foreground"
                      : "shrink-0 rounded-[4px] bg-secondary px-1.5 py-px text-muted-foreground"
                  }
                >
                  {version.status === "effective"
                    ? "生效中"
                    : version.status === "pending"
                      ? "待生效"
                      : "已停止"}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 flex items-center gap-1 text-[12px] text-text-faint">
          <History aria-hidden="true" className="size-3" />
          版本发布后不可修改，口径写错只能再发一版纠正。
          <ArrowUpRight aria-hidden="true" className="size-3" />
        </p>
      </section>
    </>
  );
}
