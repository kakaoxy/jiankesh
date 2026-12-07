"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowUpRight, Check, History } from "lucide-react";
import { useFieldArray, useForm } from "react-hook-form";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Switch, Textarea } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import {
  DrawerEyebrow,
  FormError,
  SectionTitle,
} from "@/components/custom/banks/drawer-parts";
import { PolicyTierEditor } from "@/components/custom/banks/policy-tier-editor";
import {
  formatCompanyRates,
  formatDay,
  formatPolicyValue,
  formatRate,
  tierRangeLabel,
  todayInShanghai,
  wanToYuan,
  yuanToWanInput,
} from "@/components/custom/banks/bank-utils";
import type { BranchDetailResponse, PolicyVersionResponse } from "@/lib/api/banks";
import { fetchBranch, fetchPolicies, publishPolicy } from "@/lib/api/banks";
import { ApiError } from "@/lib/api-client";
import {
  policyFormSchema,
  policyModeLabels,
  toModeOrNull,
  toRateOrNull,
  type PolicyFormValues,
  type PolicyMode,
} from "@/lib/validation/bank";

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function versionPeriod(version: PolicyVersionResponse): string {
  return version.effective_to
    ? `${formatDay(version.effective_from)} → ${formatDay(version.effective_to)}`
    : `${formatDay(version.effective_from)} 起`;
}

function ratePreview(value: string): string {
  return value.trim() === "" ? "—" : `${Number(value).toFixed(1)}‰`;
}

function versionSummary(version: PolicyVersionResponse): string {
  const hasTiers = Boolean(version.rate_tiers && version.rate_tiers.length > 0);
  const rates = hasTiers
    ? `分 ${version.rate_tiers?.length ?? 0} 档（${tierRangeLabel(version.rate_tiers)}）`
    : `员工 对公 ${formatRate(version.pub_rate)} / 对私 ${formatRate(version.pri_rate)} / 补贴 ${formatRate(version.sub_rate)}`;
  const company = hasTiers
    ? null
    : `公司 ${formatCompanyRates(version.company_pub_rate, version.company_pri_rate, version.company_sub_rate)}`;
  const policies = [
    version.stage_mode ? `阶段 ${formatPolicyValue(version.stage_mode, version.stage_value)}` : null,
    version.special_mode
      ? `特别 ${formatPolicyValue(version.special_mode, version.special_value)}`
      : null,
  ].filter(Boolean);
  return [rates, company, ...policies].filter(Boolean).join(" · ");
}

const MODE_OPTIONS: { value: PolicyMode; label: string }[] = [
  { value: "none", label: policyModeLabels.none },
  { value: "amount", label: "按金额" },
  { value: "ratio", label: "按比例" },
];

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
        <label htmlFor={`${id}-amount`} className="text-[10.5px] font-semibold">
          {label}
        </label>
        <p className="mt-0.5 text-[9px] leading-relaxed text-text-faint">{hint}</p>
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
                "border-r border-border px-2.5 py-1.5 text-[10px] last:border-r-0",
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

export function PolicyDrawer({
  open,
  branchId,
  branch,
  onClose,
  onSaved,
}: {
  open: boolean;
  branchId: number | null;
  branch?: BranchDetailResponse | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [versions, setVersions] = React.useState<PolicyVersionResponse[]>([]);
  const [detail, setDetail] = React.useState<BranchDetailResponse | null>(branch ?? null);
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [tiered, setTiered] = React.useState(false);

  const current = React.useMemo(
    () => versions.find((version) => version.is_current) ?? versions[0] ?? null,
    [versions],
  );
  const nextVersionNo = (current?.version_no ?? 0) + 1;

  const form = useForm<PolicyFormValues>({
    resolver: zodResolver(policyFormSchema),
    mode: "onBlur",
    defaultValues: {
      pub_rate: "",
      pri_rate: "",
      sub_rate: "",
      company_pub_rate: "",
      company_pri_rate: "",
      company_sub_rate: "",
      rate_tiers: [],
      stage_mode: "none",
      stage_value: "",
      stage_note: "",
      special_mode: "none",
      special_value: "",
      special_note: "",
      effective_from: todayInShanghai(),
      change_note: "",
    },
  });
  const { fields: tierFields, append, remove } = useFieldArray({
    control: form.control,
    name: "rate_tiers",
  });

  const effectiveFrom = form.watch("effective_from");
  const stageMode = form.watch("stage_mode");
  const specialMode = form.watch("special_mode");
  const tiers = form.watch("rate_tiers");
  const employeePreview = [
    ["对公", form.watch("pub_rate")],
    ["对私", form.watch("pri_rate")],
    ["补贴", form.watch("sub_rate")],
  ] as const;
  const companyPreview = [
    ["对公", form.watch("company_pub_rate")],
    ["对私", form.watch("company_pri_rate")],
    ["补贴", form.watch("company_sub_rate")],
  ] as const;

  React.useEffect(() => {
    if (!open || !branchId) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setServerError(null);
    if (branch) setDetail(branch);
    Promise.all([
      fetchPolicies(branchId),
      branch ? Promise.resolve(branch) : fetchBranch(branchId),
    ])
      .then(([response, branchDetail]) => {
        if (cancelled) return;
        const items = [...response.items].sort((a, b) => b.version_no - a.version_no);
        if (!branch) setDetail(branchDetail);
        setVersions(items);
        const latest = items.find((item) => item.is_current) ?? items[0] ?? null;
        const latestTiers = latest?.rate_tiers ?? [];
        const hasTiers = latestTiers.length > 0;
        setTiered(hasTiers);
        const today = todayInShanghai();
        const minimum = latest ? addDays(latest.effective_from, 1) : today;
        const effective = today >= minimum ? today : minimum;
        form.reset({
          pub_rate: hasTiers ? "" : (latest?.pub_rate ?? ""),
          pri_rate: hasTiers ? "" : (latest?.pri_rate ?? ""),
          sub_rate: hasTiers ? "" : (latest?.sub_rate ?? ""),
          company_pub_rate: hasTiers ? "" : (latest?.company_pub_rate ?? ""),
          company_pri_rate: hasTiers ? "" : (latest?.company_pri_rate ?? ""),
          company_sub_rate: hasTiers ? "" : (latest?.company_sub_rate ?? ""),
          rate_tiers: latestTiers.map((tier) => ({
            min_amount_wan: yuanToWanInput(tier.min_amount),
            pub_rate: tier.pub_rate ?? "",
            pri_rate: tier.pri_rate ?? "",
            sub_rate: tier.sub_rate ?? "",
            company_pub_rate: tier.company_pub_rate ?? "",
            company_pri_rate: tier.company_pri_rate ?? "",
            company_sub_rate: tier.company_sub_rate ?? "",
          })),
          stage_mode: latest?.stage_mode ?? "none",
          stage_value: latest?.stage_value ?? "",
          stage_note: latest?.stage_note ?? "",
          special_mode: latest?.special_mode ?? "none",
          special_value: latest?.special_value ?? "",
          special_note: latest?.special_note ?? "",
          effective_from: effective,
          change_note: "",
        });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof ApiError ? error.message : "政策版本加载失败，请重试。");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // branch 对象每次渲染都会变化，只在抽屉打开或机构切换时重新加载。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, branchId]);

  function onTieredChange(checked: boolean) {
    setTiered(checked);
    if (checked) {
      form.setValue("pub_rate", "");
      form.setValue("pri_rate", "");
      form.setValue("sub_rate", "");
      form.setValue("company_pub_rate", "");
      form.setValue("company_pri_rate", "");
      form.setValue("company_sub_rate", "");
      if (tierFields.length === 0) {
        append({
          min_amount_wan: "0",
          pub_rate: "",
          pri_rate: "",
          sub_rate: "",
          company_pub_rate: "",
          company_pri_rate: "",
          company_sub_rate: "",
        });
      }
    } else {
      form.setValue("rate_tiers", []);
    }
  }

  async function onSubmit(values: PolicyFormValues) {
    if (!branchId || loadError) return;
    const branchCreatedOn = detail?.created_at?.slice(0, 10);
    if (branchCreatedOn && values.effective_from < branchCreatedOn) {
      form.setError("effective_from", { message: "生效时间不得早于机构建档日" });
      return;
    }
    setServerError(null);
    setSubmitting(true);
    const hasTiers = values.rate_tiers.length > 0;
    const employeeRate = (value: string) => (hasTiers ? null : toRateOrNull(value));
    const companyRate = (value: string) => (hasTiers ? null : toRateOrNull(value));
    try {
      const created = await publishPolicy(branchId, {
        pub_rate: employeeRate(values.pub_rate),
        pri_rate: employeeRate(values.pri_rate),
        sub_rate: employeeRate(values.sub_rate),
        company_pub_rate: companyRate(values.company_pub_rate),
        company_pri_rate: companyRate(values.company_pri_rate),
        company_sub_rate: companyRate(values.company_sub_rate),
        rate_tiers: hasTiers
          ? values.rate_tiers.map((tier) => ({
              min_amount: wanToYuan(tier.min_amount_wan),
              pub_rate: toRateOrNull(tier.pub_rate),
              pri_rate: toRateOrNull(tier.pri_rate),
              sub_rate: toRateOrNull(tier.sub_rate),
              company_pub_rate: toRateOrNull(tier.company_pub_rate),
              company_pri_rate: toRateOrNull(tier.company_pri_rate),
              company_sub_rate: toRateOrNull(tier.company_sub_rate),
            }))
          : null,
        stage_mode: toModeOrNull(values.stage_mode),
        stage_value: values.stage_mode === "none" ? null : values.stage_value.trim(),
        stage_note: values.stage_mode === "none" ? null : values.stage_note.trim() || null,
        special_mode: toModeOrNull(values.special_mode),
        special_value: values.special_mode === "none" ? null : values.special_value.trim(),
        special_note: values.special_mode === "none" ? null : values.special_note.trim() || null,
        effective_from: values.effective_from,
        change_note: values.change_note.trim() || null,
      });
      onSaved(`政策 V${created.version_no} 已发布`);
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : "网络异常，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  const bankName = detail?.bank.name ?? "—";
  const branchName = detail?.name ?? "—";
  const oldImpact = !current
    ? "这是该机构的第一个版本，无旧版需要停止"
    : effectiveFrom
      ? `现行 V${current.version_no} 于 ${addDays(effectiveFrom, -1)} 停止并留档只读`
      : `现行 V${current.version_no} 于新生效日前一日停止`;

  return (
    <OverlayPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      variant="drawer"
      widthClassName="!w-[620px]"
      title="更新银行政策"
      description={`${bankName} · ${branchName} · 现行 ${current ? `V${current.version_no} · ${versionPeriod(current)}` : "未设置"}`}
      submitting={submitting}
      dirty={form.formState.isDirty}
      footer={(requestClose) => (
        <>
          <p className="mr-auto max-w-[270px] text-[9.5px] leading-relaxed text-text-faint">
            发布后名册切到 V{nextVersionNo}，{oldImpact}。
          </p>
          <ActionButton variant="secondary" onClick={requestClose} disabled={submitting}>
            取消
          </ActionButton>
          <ActionButton
            type="submit"
            form="policy-form"
            disabled={submitting || loading || !!loadError}
          >
            <Check aria-hidden="true" />
            {submitting ? "发布中…" : "发布更新"}
          </ActionButton>
        </>
      )}
    >
      <DrawerEyebrow text={`POLICY RATES · NEW VERSION · V${nextVersionNo}`} />
      <div className="mb-4 rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2.5 text-[10.5px] leading-relaxed text-primary-text">
        更新政策 = 发布新版 V{nextVersionNo}：V{nextVersionNo} 自 {formatDay(effectiveFrom)} 生效，
        {current
          ? `现行 V${current.version_no} 于 ${addDays(effectiveFrom || todayInShanghai(), -1)} 停止并留档只读。`
          : "这是该机构的第一个版本，无旧版需要停止。"}
        员工返点与公司结算分别入账，订单按签单确认日落在哪一版，就用哪一版结算。
      </div>

      <div className="mb-4 flex items-center gap-2.5 rounded-[6px] border border-divider-users bg-surface-raised px-3 py-2">
        <span className="flex size-[34px] items-center justify-center rounded-[7px] border border-primary-border bg-primary-soft-strong text-[11px] font-bold text-primary-text">
          {bankName.slice(0, 1)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[11.5px] font-semibold">{bankName}</p>
          <p className="truncate text-[9px] text-muted-foreground">
            {branchName} · 政策按「银行 · 机构」一行维护，与合作银行名册逐行对应
          </p>
        </div>
      </div>

      {loadError ? (
        <div className="mb-4 rounded-[6px] border border-primary-border bg-card px-3 py-2">
          <FormError>{loadError}</FormError>
        </div>
      ) : null}
      {serverError ? (
        <div className="mb-4 rounded-[6px] border border-primary-border bg-card px-3 py-2">
          <FormError>{serverError}</FormError>
        </div>
      ) : null}

      <form id="policy-form" noValidate onSubmit={form.handleSubmit(onSubmit)}>
        <fieldset
          disabled={loading || !!loadError}
          className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0"
        >
        <section>
          <SectionTitle index="01" title="返点（千分之）" hint="员工端与公司端独立，无此项留空" />
          <div className="mb-3 flex items-center justify-between gap-3 rounded-[6px] border border-divider-users bg-surface-raised px-3 py-2">
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold">按按揭金额分档</p>
              <p className="mt-0.5 text-[9px] leading-relaxed text-text-faint">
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
                  <span className="text-[9.5px] font-semibold text-primary-text">员工端 · 给销售</span>
                  <span className="text-[8.5px] text-text-faint">销售返佣按此计提</span>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {(
                    [
                      ["pub_rate", "对公返点", "pub-rate"],
                      ["pri_rate", "对私返点", "pri-rate"],
                      ["sub_rate", "对公补贴", "sub-rate"],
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
                        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[10px] text-text-faint">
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
                  <span className="text-[9.5px] font-semibold text-status-production-foreground">
                    公司端 · 银行结算给公司
                  </span>
                  <span className="text-[8.5px] text-text-faint">与员工端独立记账</span>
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
                        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[10px] text-text-faint">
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
            <div className="mt-3 rounded-[6px] bg-secondary px-2.5 py-2 text-[9.5px]">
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
                    <strong className="text-primary-text">{ratePreview(tier.pri_rate)}</strong> /{" "}
                    <strong className="text-primary-text">{ratePreview(tier.sub_rate)}</strong>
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
            <div className="mt-3 flex flex-col gap-1 rounded-[6px] bg-secondary px-2.5 py-2 text-[9.5px]">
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
                    <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[10px] text-text-faint">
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
                    <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[10px] text-text-faint">
                      {specialMode === "amount" ? "元/单" : "‰"}
                    </span>
                  </div>
                </Field>
                <Field
                  label="适用说明"
                  htmlFor="special-note"
                  error={form.formState.errors.special_note?.message}
                  description="选填，例如：元旦后放款，对公补贴万 7"
                >
                  <Textarea
                    id="special-note"
                    rows={2}
                    placeholder="如：元旦后放款，对公补贴万 7"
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
            <p className="py-3 text-[10.5px] text-muted-foreground">正在加载版本记录…</p>
          ) : versions.length === 0 ? (
            <p className="py-3 text-[10.5px] text-muted-foreground">尚无历史版本，本次发布为 V1。</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {versions.slice(0, 4).map((version) => (
                <li
                  key={version.id}
                  className="flex items-center gap-2 rounded-[6px] border border-divider-users px-2.5 py-1.5 text-[9.5px]"
                >
                  <span className="w-7 font-bold text-primary-text">V{version.version_no}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {versionPeriod(version)} · {versionSummary(version)}
                  </span>
                  <span
                    className={
                      version.status === "effective"
                        ? "shrink-0 rounded-[3px] bg-status-production px-1.5 py-px text-status-production-foreground"
                        : "shrink-0 rounded-[3px] bg-secondary px-1.5 py-px text-muted-foreground"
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
          <p className="mt-2 flex items-center gap-1 text-[9.5px] text-text-faint">
            <History aria-hidden="true" className="size-3" />
            版本发布后不可修改，口径写错只能再发一版纠正。
            <ArrowUpRight aria-hidden="true" className="size-3" />
          </p>
        </section>
        </fieldset>
      </form>
    </OverlayPanel>
  );
}
