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
  formatDay,
  formatRate,
  tierRangeLabel,
  todayInShanghai,
  wanToYuan,
  yuanToWanInput,
} from "@/components/custom/banks/bank-utils";
import type { BranchDetailResponse, PolicyVersionResponse } from "@/lib/api/banks";
import { fetchBranch, fetchPolicies, publishPolicy } from "@/lib/api/banks";
import { ApiError } from "@/lib/api-client";
import { policyFormSchema, toRateOrNull, type PolicyFormValues } from "@/lib/validation/bank";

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
      rate_tiers: [],
      stage_reward: "",
      stage_reward_note: "",
      opening_reward: "",
      effective_from: todayInShanghai(),
      change_note: "",
    },
  });
  const { fields: tierFields, append, remove } = useFieldArray({
    control: form.control,
    name: "rate_tiers",
  });

  const effectiveFrom = form.watch("effective_from");
  const tiers = form.watch("rate_tiers");
  const flatPreview = [
    ["对公", form.watch("pub_rate")],
    ["对私", form.watch("pri_rate")],
    ["补贴", form.watch("sub_rate")],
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
          rate_tiers: latestTiers.map((tier) => ({
            min_amount_wan: yuanToWanInput(tier.min_amount),
            pub_rate: tier.pub_rate ?? "",
            pri_rate: tier.pri_rate ?? "",
            sub_rate: tier.sub_rate ?? "",
          })),
          stage_reward: latest?.stage_reward ?? "",
          stage_reward_note: latest?.stage_reward_note ?? "",
          opening_reward: latest?.opening_reward ?? "",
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
      if (tierFields.length === 0) {
        append({ min_amount_wan: "0", pub_rate: "", pri_rate: "", sub_rate: "" });
      }
    } else {
      form.setValue("rate_tiers", []);
    }
  }

  async function onSubmit(values: PolicyFormValues) {
    if (!branchId || loadError) return;
    setServerError(null);
    setSubmitting(true);
    const hasTiers = values.rate_tiers.length > 0;
    try {
      const created = await publishPolicy(branchId, {
        pub_rate: hasTiers ? null : toRateOrNull(values.pub_rate),
        pri_rate: hasTiers ? null : toRateOrNull(values.pri_rate),
        sub_rate: hasTiers ? null : toRateOrNull(values.sub_rate),
        rate_tiers: hasTiers
          ? values.rate_tiers.map((tier) => ({
              min_amount: wanToYuan(tier.min_amount_wan),
              pub_rate: toRateOrNull(tier.pub_rate),
              pri_rate: toRateOrNull(tier.pri_rate),
              sub_rate: toRateOrNull(tier.sub_rate),
            }))
          : null,
        stage_reward: values.stage_reward.trim() || null,
        stage_reward_note: values.stage_reward_note.trim() || null,
        opening_reward: values.opening_reward.trim() || null,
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
        订单按签单确认日落在哪一版，就用哪一版结算。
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
          <SectionTitle index="01" title="返点（千分之）" hint="无此项留空，名册显示「—」" />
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
          )}

          {tiered ? (
            <div className="mt-3 rounded-[6px] bg-secondary px-2.5 py-2 text-[9.5px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-muted-foreground">名册预览</span>
                <span className="text-muted-foreground">
                  分 <strong className="text-primary-text">{tiers.length}</strong> 档 ·
                  显示各档最高返点
                </span>
                <span className="ml-auto text-text-faint">金额单位：万元</span>
              </div>
              <div className="mt-1 flex flex-col gap-0.5">
                {tiers.map((tier, index) => (
                  <span key={index} className="truncate text-muted-foreground">
                    ≥{tier.min_amount_wan || "0"} 万：对公{" "}
                    <strong className="text-primary-text">{ratePreview(tier.pub_rate)}</strong> ·
                    对私 <strong className="text-primary-text">{ratePreview(tier.pri_rate)}</strong>{" "}
                    · 补贴{" "}
                    <strong className="text-primary-text">{ratePreview(tier.sub_rate)}</strong>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[6px] bg-secondary px-2.5 py-2 text-[9.5px]">
              <span className="font-semibold text-muted-foreground">名册预览</span>
              {flatPreview.map(([label, value]) => (
                <span key={label} className="text-muted-foreground">
                  {label}{" "}
                  <strong className={value ? "text-primary-text" : "text-text-faint"}>
                    {value ? `${Number(value).toFixed(1)}‰` : "—"}
                  </strong>
                </span>
              ))}
              <span className="ml-auto text-text-faint">保留 1 位小数</span>
            </div>
          )}
        </section>

        <section>
          <SectionTitle index="02" title="奖励政策" hint="写清金额与适用口径，无则留空" />
          <div className="flex flex-col gap-[14px]">
            <Field
              label="阶段性奖励"
              htmlFor="stage-reward"
              error={form.formState.errors.stage_reward?.message}
              description="按单 / 按户 / 按笔写明，例如：三季度房东开卡奖励 500 元/单"
            >
              <Input
                id="stage-reward"
                placeholder="如：三季度房东开卡奖励 500 元/单"
                {...form.register("stage_reward")}
              />
            </Field>
            <Field
              label="阶段性奖励说明"
              htmlFor="stage-reward-note"
              error={form.formState.errors.stage_reward_note?.message}
              description="选填，说明奖励的适用条件，显示在详情页奖励下方"
            >
              <Input
                id="stage-reward-note"
                placeholder="如：对公开卡且房东本人办理"
                {...form.register("stage_reward_note")}
              />
            </Field>
            <Field
              label="开门红特别奖励政策"
              htmlFor="opening-reward"
              error={form.formState.errors.opening_reward?.message}
              description="注明元旦前 / 后与适用对象，例如：元旦后放款，对公补贴万 7"
            >
              <Textarea
                id="opening-reward"
                rows={2}
                placeholder="如：元旦后放款，对公补贴万 7"
                {...form.register("opening_reward")}
              />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle index="03" title="生效时间与变更说明" hint="旧版前一日停止" />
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
                min={current ? addDays(current.effective_from, 1) : undefined}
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
                placeholder="如：仅限对公业务 / 需随申办受理"
                {...form.register("change_note")}
              />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle index="04" title="历史版本" hint={`共 ${versions.length} 版`} />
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
                    {versionPeriod(version)} ·{" "}
                    {version.rate_tiers && version.rate_tiers.length > 0
                      ? `分 ${version.rate_tiers.length} 档 · ${tierRangeLabel(version.rate_tiers)}`
                      : `对公 ${formatRate(version.pub_rate)} · 对私 ${formatRate(version.pri_rate)} · 补贴 ${formatRate(version.sub_rate)}`}
                  </span>
                  <span
                    className={
                      version.is_current
                        ? "shrink-0 rounded-[3px] bg-status-production px-1.5 py-px text-status-production-foreground"
                        : "shrink-0 rounded-[3px] bg-secondary px-1.5 py-px text-muted-foreground"
                    }
                  >
                    {version.is_current ? "生效中" : "已停止"}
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
