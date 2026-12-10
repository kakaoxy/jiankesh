"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CircleAlert, Loader2 } from "lucide-react";

import { Checkbox, Field, Textarea } from "@/components/custom/form-controls";
import { InfoGrid } from "@/components/custom/orders/order-ui";
import { MoneyField, Segment } from "@/components/custom/orders/order-form-fields";
import { SignConfirmSection } from "@/components/custom/orders/sign-confirm-section";
import { SalesPolicyTags } from "@/components/custom/orders/sales-policy-tags";
import { resolvePolicy, type PolicyResolveResponse } from "@/lib/api/banks";
import { formatMoney, formatRate, formatWan, salesPolicyBreakdown, salesPolicyOptionLabel, todayISO } from "@/lib/orders/presentation";
import type { FieldErrors, SignFormState, SignPolicyForm, SignPolicyStatus } from "@/lib/orders/sign-form";
import type { SalesPolicyDetail } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

export function SignConfirmPolicyCostPanel({
  branchId,
  policyDate,
  policyForm,
  onPolicyChange,
  policyError,
  onStatus,
  form,
  errors,
  editing,
  onEdit,
  onCancel,
  onSave,
  disabled,
  baseAmountWan,
  patch,
  clearError,
}: {
  branchId: number | null;
  policyDate: string;
  policyForm: SignPolicyForm;
  onPolicyChange: (next: Partial<SignPolicyForm>) => void;
  policyError?: string;
  onStatus: (status: SignPolicyStatus) => void;
  form: SignFormState;
  errors: FieldErrors;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  disabled: boolean;
  baseAmountWan: number;
  patch: (next: Partial<SignFormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
}) {
  const [state, setState] = useState<
    { status: "loading" } | { status: "ready"; data: PolicyResolveResponse } | { status: "error"; message: string }
  >({ status: "loading" });
  // 未填签单日期时按今天预览，避免只读态一片「—」；提交时仍以签单日期锁定政策。
  const effectivePolicyDate = policyDate || todayISO();
  const previewing = !policyDate;

  useEffect(() => {
    if (!branchId) return;
    const controller = new AbortController();
    // 金额按位输入时每敲一次都会改依赖：防抖后再取政策，避免逐字重发请求。
    const timer = window.setTimeout(() => {
      setState((current) => (current.status === "loading" ? current : { status: "loading" }));
      void resolvePolicy(branchId, effectivePolicyDate, String(Math.round(baseAmountWan * 10000)))
        .then((data) => {
          if (controller.signal.aborted) return;
          setState({ status: "ready", data });
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          const message = reason instanceof Error ? reason.message : "政策读取失败";
          setState({ status: "error", message });
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [branchId, effectivePolicyDate, baseAmountWan]);

  const resolved = state.status === "ready" ? state.data : null;
  const matched = resolved?.matched ?? null;
  const pubRate = matched?.pub_rate ? Number(matched.pub_rate) : null;
  const priRate = matched?.pri_rate ? Number(matched.pri_rate) : null;
  const subRate = matched?.sub_rate ? Number(matched.sub_rate) : null;
  const rate = policyForm.side === "pub" ? pubRate : priRate;
  const stageMode = matched?.stage_mode ?? null;
  const stageValue = matched?.stage_value ? Number(matched.stage_value) : null;
  const specialMode = matched?.special_mode ?? null;
  const specialValue = matched?.special_value ? Number(matched.special_value) : null;
  const stageEnabled = stageMode !== null && stageValue !== null;
  const specialEnabled = specialMode !== null && specialValue !== null;
  // 纯公积金没有商贷金额：政策基数为 0，阶段/特别政策是按单固定金额，同样不参与，政策合计为 0。
  const baseIsZero = baseAmountWan <= 0;
  const subsidyAvailable = subRate !== null && policyForm.side === "pub" && !baseIsZero;
  const stageAvailable = stageEnabled && !baseIsZero;
  const specialAvailable = specialEnabled && !baseIsZero;

  // 换机构后旧机构的选择可能失效：自动落到可用的一侧并清掉不可用的补贴/阶段/特别选项。
  useEffect(() => {
    if (!matched) return;
    const next: Partial<SignPolicyForm> = {};
    if (policyForm.side === "pri" && priRate === null && pubRate !== null) {
      next.side = "pub";
      next.pubSubsidy = false;
    } else if (policyForm.side === "pub" && pubRate === null && priRate !== null) {
      next.side = "pri";
      next.pubSubsidy = false;
    }
    if (!stageAvailable && policyForm.stageApplied) next.stageApplied = false;
    if (!specialAvailable && policyForm.specialApplied) next.specialApplied = false;
    if (policyForm.pubSubsidy && !subsidyAvailable) {
      next.pubSubsidy = false;
    }
    if (Object.keys(next).length > 0) onPolicyChange(next);
  }, [
    matched,
    priRate,
    pubRate,
    subsidyAvailable,
    stageAvailable,
    specialAvailable,
    policyForm,
    onPolicyChange,
  ]);
  const hint =
    state.status === "loading"
      ? "正在读取该机构在签单日期的政策…"
      : state.status === "error"
        ? state.message
        : !matched
          ? resolved?.message || "该机构在签单日期暂无可用的销售政策。"
          : !pubRate && !priRate
            ? "该机构政策未配置对公/对私返点，暂不能签单。"
            : `V${matched.version_no} · 商贷基数 ${formatWan(baseAmountWan)} 万${baseIsZero ? "（纯公积金无商贷金额，政策合计为 0）" : ""}${previewing ? " · 未选签单日期，按今天预览" : ""}`;
  const costValue = form.costIncurred ? Number(form.costAmount) || 0 : 0;
  const breakdown =
    matched && rate !== null
      ? salesPolicyBreakdown(baseAmountWan, {
          side: policyForm.side,
          rate,
          pubSubsidy: subsidyAvailable && policyForm.pubSubsidy,
          pubSubsidyRate: subRate,
          stageMode: stageAvailable && policyForm.stageApplied ? stageMode : null,
          stageValue: stageAvailable && policyForm.stageApplied ? stageValue : null,
          specialMode: specialAvailable && policyForm.specialApplied ? specialMode : null,
          specialValue: specialAvailable && policyForm.specialApplied ? specialValue : null,
        })
      : null;
  const totalYuan = breakdown
    ? breakdown.base + breakdown.subsidy + breakdown.stage + breakdown.special
    : null;
  const policyLabel =
    matched && rate !== null ? `${policyForm.side === "pub" ? "对公" : "对私"} ${formatRate(rate)}` : undefined;

  // 031：本次提交将锁定的政策明细，只读块、侧栏与确认弹窗共用同一份实时值。
  // 必须 memo：它同时是下面 onStatus effect 的依赖，每次渲染新建对象会让父级反复 setState。
  const liveDetail = useMemo<SalesPolicyDetail | undefined>(() => {
    if (!matched || rate === null || totalYuan === null) return undefined;
    const stageApplied = stageAvailable && policyForm.stageApplied;
    const specialApplied = specialAvailable && policyForm.specialApplied;
    return {
      side: policyForm.side,
      rate,
      pubSubsidy: subsidyAvailable && policyForm.pubSubsidy,
      pubSubsidyRate: subRate,
      stageMode: stageApplied ? stageMode : null,
      stageValue: stageApplied ? stageValue : null,
      specialMode: specialApplied ? specialMode : null,
      specialValue: specialApplied ? specialValue : null,
      amount: totalYuan,
      versionNo: matched.version_no,
    };
  }, [
    matched,
    rate,
    totalYuan,
    policyForm.side,
    policyForm.pubSubsidy,
    policyForm.stageApplied,
    policyForm.specialApplied,
    subsidyAvailable,
    stageAvailable,
    specialAvailable,
    subRate,
    stageMode,
    stageValue,
    specialMode,
    specialValue,
  ]);

  // 政策状态统一出口：读取结果与失败原因的 onStatus 只在这里写，避免异步回调与渲染 effect
  // 两处写同一状态而互相覆盖（曾出现切换机构后中间态残留）。
  // 提示文案在 effect 内由 state 派生，依赖数组只放 state 本体，避免派生值散落成额外依赖。
  useEffect(() => {
    if (!branchId) {
      onStatus({ ready: false, hint: "请先选择签单机构" });
      return;
    }
    if (state.status === "loading") {
      onStatus({ ready: false, hint: "正在读取该机构在签单日期的政策…" });
      return;
    }
    if (state.status === "error") {
      onStatus({ ready: false, hint: state.message || "政策读取失败" });
      return;
    }
    if (!matched) {
      onStatus({ ready: false, hint: state.data.message || "该机构在签单日期暂无可用的销售政策。" });
      return;
    }
    if (!pubRate && !priRate) {
      onStatus({ ready: false, hint: "该机构政策未配置对公/对私返点，暂不能签单。" });
      return;
    }
    if (rate === null || totalYuan === null) {
      onStatus({ ready: false, hint: "该机构政策未配置当前政策类型，请切换对公/对私。" });
      return;
    }
    onStatus({ ready: true, hint: "", amount: totalYuan, label: policyLabel, versionNo: matched.version_no, detail: liveDetail });
  }, [
    branchId,
    state,
    matched,
    pubRate,
    priRate,
    rate,
    totalYuan,
    policyLabel,
    liveDetail,
    onStatus,
  ]);

  const readOnlyHint =
    state.status === "loading"
      ? "正在读取该机构政策…"
      : state.status === "error"
        ? state.message
        : !branchId
          ? "请先选择签单机构，政策读取后会自动带出。"
          : !matched
            ? resolved?.message || "该机构在签单日期暂无可用的销售政策。"
            : !rate
              ? "该机构政策未配置当前政策类型，请切换对公/对私。"
              : `V${matched.version_no} · 商贷基数 ${formatWan(baseAmountWan)} 万${baseIsZero ? "（纯公积金无商贷金额，政策合计为 0）" : ""}${previewing ? " · 未选签单日期，暂按今天预览，选定日期后重新计算" : ""}`;
  const readOnlyTone =
    state.status === "ready" && matched && rate
      ? "text-muted-foreground"
      : state.status === "error" || (state.status === "ready" && !matched)
        ? "text-destructive"
        : "text-[#8a5300]";

  return (
    <SignConfirmSection
      block="policy"
      hint="政策决定返点 · 成本不参与返点计算"
      editing={editing}
      disabled={disabled}
      onEdit={onEdit}
      onCancel={onCancel}
      onSave={onSave}
    >
      {editing ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-[11px] font-medium text-foreground">
              政策类型 <span className="text-destructive">*</span>
            </p>
            <Segment
              id="sign-policy-side"
              ariaLabel="销售政策类型"
              options={[
                { value: "pri", label: priRate !== null ? `对私 ${formatRate(priRate)}` : "对私 未配置", disabled: priRate === null },
                { value: "pub", label: pubRate !== null ? `对公 ${formatRate(pubRate)}` : "对公 未配置", disabled: pubRate === null },
              ]}
              value={policyForm.side}
              onChange={(next) => {
                const side = next as SignPolicyForm["side"];
                onPolicyChange({ side, pubSubsidy: side === "pub" ? policyForm.pubSubsidy : false });
              }}
            />
            {policyError ? <p className="mt-1 text-[11px] text-destructive">{policyError}</p> : null}
          </div>
          <div className="rounded-[8px] bg-secondary px-3.5 py-2.5 text-[10px] leading-[1.7] text-muted-foreground">
            <p>
              政策费率：
              <span className="font-semibold text-foreground">{rate !== null ? formatRate(rate) : "—"}</span>
            </p>
            <p>
              商贷基数：<span className="font-semibold text-foreground">{formatWan(baseAmountWan)} 万</span>
            </p>
            <p className={state.status === "ready" && matched ? "text-[#8a5300]" : "text-destructive"}>{hint}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label
              className={cn(
                "flex items-center gap-2 rounded-[8px] border border-border px-3 py-2 text-[10px]",
                !subsidyAvailable && "opacity-60",
              )}
            >
              <Checkbox
                checked={subsidyAvailable && policyForm.pubSubsidy}
                disabled={!subsidyAvailable}
                onChange={(event) => onPolicyChange({ pubSubsidy: event.target.checked })}
              />
              对公补贴{subRate ? ` ${formatRate(subRate)}` : " 未配置"}
              {baseIsZero ? " · 不参与" : ""}
            </label>
            <label
              className={cn(
                "flex items-center gap-2 rounded-[8px] border border-border px-3 py-2 text-[10px]",
                !stageAvailable && "opacity-60",
              )}
            >
              <Checkbox
                checked={stageAvailable && policyForm.stageApplied}
                disabled={!stageAvailable}
                onChange={(event) => onPolicyChange({ stageApplied: event.target.checked })}
              />
              阶段政策
              {stageAvailable
                ? ` ${salesPolicyOptionLabel(stageMode, stageValue)}`
                : baseIsZero
                  ? " · 不参与"
                  : " 未配置"}
            </label>
            <label
              className={cn(
                "flex items-center gap-2 rounded-[8px] border border-border px-3 py-2 text-[10px]",
                !specialAvailable && "opacity-60",
              )}
            >
              <Checkbox
                checked={specialAvailable && policyForm.specialApplied}
                disabled={!specialAvailable}
                onChange={(event) => onPolicyChange({ specialApplied: event.target.checked })}
              />
              特别政策
              {specialAvailable
                ? ` ${salesPolicyOptionLabel(specialMode, specialValue)}`
                : baseIsZero
                  ? " · 不参与"
                  : " 未配置"}
            </label>
          </div>
          {!matched && state.status === "ready" ? (
            <div className="flex items-start gap-2 rounded-[8px] border border-[#f0d9a8] bg-[#fdf8ec] px-3 py-2.5 text-[10px] leading-[1.6] text-[#8a5300]">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>
                未匹配到可用政策，签单会被阻断。请先到
                <Link href={`/banks?branch=${branchId ?? ""}`} className="mx-1 font-semibold underline">
                  银行政策
                </Link>
                配置该机构政策。
              </span>
            </div>
          ) : null}
          {state.status === "loading" ? (
            <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <Loader2 aria-hidden="true" className="size-3 animate-spin" /> 读取政策中…
            </p>
          ) : null}

          <div className="border-t border-divider-users pt-4">
            <p className="mb-2 text-[10px] text-muted-foreground">
              成本单笔计入财务订单「其他成本」，不参与返点计算，负数表示补贴或冲减。
            </p>
            <Segment
              id="sign-cost-choice"
              ariaLabel="是否有支出"
              className="max-w-[280px]"
              options={[
                { value: "yes", label: "有支出" },
                { value: "no", label: "无支出" },
              ]}
              value={form.costIncurred ? "yes" : "no"}
              onChange={(next) => {
                patch({ costIncurred: next === "yes" });
                clearError("cost");
              }}
            />
            {form.costIncurred ? (
              <div className="mt-3 flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)]">
                  <MoneyField
                    id="sign-cost"
                    label="成本金额"
                    value={form.costAmount}
                    onChange={(value) => {
                      patch({ costAmount: value });
                      clearError("cost");
                    }}
                    error={errors.cost}
                    required
                    unit="元"
                    step={0.01}
                    allowNegative
                  />
                  <div className="flex items-end pb-2 text-[9.5px] leading-[1.5] text-muted-foreground">
                    成本计入“其他成本 · 单笔归集”，审批通过后进入财务订单；可填负数表示补贴或冲减，不能为 0。
                  </div>
                </div>
                <Field label="成本备注" htmlFor="sign-cost-note" description={`最多 200 字 · ${form.costNote.length}/200`}>
                  <Textarea
                    id="sign-cost-note"
                    maxLength={200}
                    rows={2}
                    value={form.costNote}
                    onChange={(event) => patch({ costNote: event.target.value })}
                    placeholder="列明成本构成，便于财务核对"
                  />
                </Field>
              </div>
            ) : (
              <div className="mt-3 rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[10px] leading-[1.5] text-muted-foreground">
                选择“无支出”后成本金额记为 0，提交前检查会提示确认；如需补录请在审批前联系跟单主管。
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {liveDetail ? (
            <div className="rounded-[8px] border border-divider-users bg-[#fbf9f7] px-3 py-2.5">
              <SalesPolicyTags detail={liveDetail} hint="签单确认锁定 · 只读" />
            </div>
          ) : null}
          <InfoGrid
            columns={2}
            items={[
              {
                label: "政策合计",
                value:
                  matched && rate !== null && breakdown
                    ? `${formatWan((breakdown.base + breakdown.subsidy + breakdown.stage + breakdown.special) / 10000)} 万`
                    : "—",
              },
              {
                label: "政策版本",
                value: matched ? `V${matched.version_no}` : "—",
              },
            ]}
          />
          <p className={cn("text-[10px] leading-[1.6]", readOnlyTone)}>{readOnlyHint}</p>
          <div className="border-t border-divider-users pt-3">
            <p className="mb-2 text-[9px] font-medium tracking-[0.06em] text-muted-foreground">成本</p>
            <InfoGrid
              columns={3}
              items={[
                { label: "是否有支出", value: form.costIncurred ? "有支出" : "无支出" },
                {
                  label: "成本金额",
                  value: form.costIncurred ? `${formatMoney(costValue)} 元` : "0 元",
                },
                { label: "成本备注", value: form.costIncurred ? form.costNote || "—" : "—", full: true },
              ]}
            />
          </div>
        </div>
      )}
    </SignConfirmSection>
  );
}
