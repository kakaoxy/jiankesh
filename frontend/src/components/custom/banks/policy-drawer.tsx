"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react";
import { useFieldArray, useForm } from "react-hook-form";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import {
  DrawerEyebrow,
  FormError,
} from "@/components/custom/banks/drawer-parts";
import {
  formatDay,
  todayInShanghai,
  wanToYuan,
  yuanToWanInput,
} from "@/components/custom/banks/bank-utils";
import type { BranchDetailResponse, PolicyVersionResponse } from "@/lib/api/banks";
import { fetchBranch, fetchPolicies, publishPolicy } from "@/lib/api/banks";
import { ApiError } from "@/lib/api-client";
import {
  policyFormSchema,
  toModeOrNull,
  toRateOrNull,
  type PolicyFormValues,
} from "@/lib/validation/bank";
import { addDays, versionPeriod } from "@/components/custom/banks/policy-drawer-utils";
import { PolicyFormFields } from "@/components/custom/banks/policy-drawer-form";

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
          company_pub_rate: hasTiers ? "" : (latest?.company_pub_rate ?? ""),
          company_pri_rate: hasTiers ? "" : (latest?.company_pri_rate ?? ""),
          company_sub_rate: hasTiers ? "" : (latest?.company_sub_rate ?? ""),
          rate_tiers: latestTiers.map((tier) => ({
            min_amount_wan: yuanToWanInput(tier.min_amount),
            pub_rate: tier.pub_rate ?? "",
            pri_rate: tier.pri_rate ?? "",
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
      form.setValue("company_pub_rate", "");
      form.setValue("company_pri_rate", "");
      form.setValue("company_sub_rate", "");
      if (tierFields.length === 0) {
        append({
          min_amount_wan: "0",
          pub_rate: "",
          pri_rate: "",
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
        company_pub_rate: companyRate(values.company_pub_rate),
        company_pri_rate: companyRate(values.company_pri_rate),
        company_sub_rate: companyRate(values.company_sub_rate),
        rate_tiers: hasTiers
          ? values.rate_tiers.map((tier) => ({
              min_amount: wanToYuan(tier.min_amount_wan),
              pub_rate: toRateOrNull(tier.pub_rate),
              pri_rate: toRateOrNull(tier.pri_rate),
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
          <p className="mr-auto max-w-[270px] text-[12px] leading-relaxed text-text-faint">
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
      <div className="mb-4 rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2.5 text-[12px] leading-relaxed text-primary-text">
        更新政策 = 发布新版 V{nextVersionNo}：V{nextVersionNo} 自 {formatDay(effectiveFrom)} 生效，
        {current
          ? `现行 V${current.version_no} 于 ${addDays(effectiveFrom || todayInShanghai(), -1)} 停止并留档只读。`
          : "这是该机构的第一个版本，无旧版需要停止。"}
        员工返点与公司结算分别入账，订单按签单确认日落在哪一版，就用哪一版结算。
      </div>

      <div className="mb-4 flex items-center gap-2.5 rounded-[6px] border border-divider-users bg-surface-raised px-3 py-2">
        <span className="flex size-[34px] items-center justify-center rounded-[8px] border border-primary-border bg-primary-soft-strong text-[13px] font-bold text-primary-text">
          {bankName.slice(0, 1)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{bankName}</p>
          <p className="truncate text-[12px] text-muted-foreground">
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
          <PolicyFormFields
            form={form}
            tierFields={tierFields}
            append={append}
            remove={remove}
            tiered={tiered}
            onTieredChange={onTieredChange}
            loading={loading}
            loadError={loadError}
            versions={versions}
            current={current}
            detail={detail}
            nextVersionNo={nextVersionNo}
          />
        </fieldset>
      </form>
    </OverlayPanel>
  );
}
