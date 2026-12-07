"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CircleAlert, Loader2 } from "lucide-react";

import { Checkbox } from "@/components/custom/form-controls";
import { InfoGrid, OrderPanel, SectionTitle } from "@/components/custom/orders/order-ui";
import { resolvePolicy, type PolicyResolveResponse } from "@/lib/api/banks";
import { formatRate, formatWan } from "@/lib/orders/presentation";
import type { Order, SalesPolicySide } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

export type SignPolicyForm = {
  side: SalesPolicySide;
  pubSubsidy: boolean;
  stageApplied: boolean;
  specialApplied: boolean;
};

export function SignConfirmPolicyPanel({
  order,
  form,
  editable,
  baseAmountWan,
  error,
  onChange,
  onStatus,
}: {
  order: Order;
  form: SignPolicyForm;
  editable?: boolean;
  baseAmountWan: number;
  error?: string;
  onChange: (next: Partial<SignPolicyForm>) => void;
  onStatus: (status: { ready: boolean; hint: string }) => void;
}) {
  const [state, setState] = useState<
    { status: "loading" } | { status: "ready"; data: PolicyResolveResponse } | { status: "error"; message: string }
  >({ status: "loading" });
  const branchId = order.bankBranchId;
  const policyDate = order.signDate;

  useEffect(() => {
    if (!editable || !branchId || !policyDate) return;
    const controller = new AbortController();
    onStatus({ ready: false, hint: "正在读取该机构在签单日期的政策…" });
    void resolvePolicy(branchId, policyDate, String(Math.round(baseAmountWan * 10000)))
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ status: "ready", data });
        if (!data.matched) {
          onStatus({ ready: false, hint: data.message || "该机构在签单日期暂无可用的给销售政策。" });
        } else if (!data.matched.pub_rate && !data.matched.pri_rate) {
          onStatus({ ready: false, hint: "该机构政策未配置对公/对私返点，暂不能签单。" });
        } else {
          onStatus({ ready: true, hint: "" });
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        const message = reason instanceof Error ? reason.message : "政策读取失败";
        setState({ status: "error", message });
        onStatus({ ready: false, hint: message });
      });
    return () => controller.abort();
  }, [branchId, policyDate, baseAmountWan, editable, onStatus]);

  if (!editable) {
    return (
      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={4} title="销售政策" hint="签单确认时锁定 · 金额不可手改" />
          <InfoGrid
            columns={3}
            items={[
              { label: "给销售政策", value: order.salesPolicy ?? "—" },
              {
                label: "政策合计",
                value: order.salesPolicyDetail ? `${formatWan(order.salesPolicyDetail.amount)} 万` : "—",
              },
              { label: "政策版本", value: order.salesPolicyDetail?.versionNo ? `V${order.salesPolicyDetail.versionNo}` : "—" },
            ]}
          />
        </div>
      </OrderPanel>
    );
  }

  const resolved = state.status === "ready" ? state.data : null;
  const matched = resolved?.matched ?? null;
  const pubRate = matched?.pub_rate ? Number(matched.pub_rate) : null;
  const priRate = matched?.pri_rate ? Number(matched.pri_rate) : null;
  const subRate = matched?.sub_rate ? Number(matched.sub_rate) : null;
  const rate = form.side === "pub" ? pubRate : priRate;
  const stageMode = matched?.stage_mode ?? null;
  const stageValue = matched?.stage_value ? Number(matched.stage_value) : null;
  const specialMode = matched?.special_mode ?? null;
  const specialValue = matched?.special_value ? Number(matched.special_value) : null;
  const stageEnabled = stageMode !== null && stageValue !== null;
  const specialEnabled = specialMode !== null && specialValue !== null;
  const hint =
    state.status === "loading"
      ? "正在读取该机构在签单日期的政策…"
      : state.status === "error"
        ? state.message
        : !matched
          ? resolved?.message || "该机构在签单日期暂无可用的给销售政策。"
          : !pubRate && !priRate
            ? "该机构政策未配置对公/对私返点，暂不能签单。"
            : `V${matched.version_no} · 基数 ${formatWan(baseAmountWan)} 万`;

  return (
    <OrderPanel>
      <div className="flex flex-col gap-4">
        <SectionTitle index={4} title="销售政策" hint="签单必填 · 按商贷金额计算 · 金额不可手改" />
        <p className="text-[9px] leading-[1.6] text-muted-foreground">
          政策在签单确认时按当前签单机构、签单日期与商贷金额解析，系统自动计算合计；换行后按新机构重新解析。
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-[11px] font-medium text-foreground">
              政策类型 <span className="text-destructive">*</span>
            </p>
            <div className="inline-flex w-full rounded-[7px] bg-[#f7f4f1] p-0.5" role="radiogroup" aria-label="销售政策类型">
              {(["pri", "pub"] as const).map((side) => {
                const available = side === "pub" ? pubRate !== null : priRate !== null;
                return (
                  <button
                    key={side}
                    type="button"
                    role="radio"
                    aria-checked={form.side === side}
                    disabled={!available}
                    onClick={() => onChange({ side, pubSubsidy: side === "pub" ? form.pubSubsidy : false })}
                    className={cn(
                      "h-8 flex-1 rounded-[6px] text-[10px]",
                      form.side === side
                        ? "border border-primary-border bg-card font-semibold text-primary-text"
                        : "text-muted-foreground hover:text-foreground disabled:text-muted-foreground/50",
                    )}
                  >
                    {side === "pri" ? "对私" : "对公"}
                    {available ? ` ${formatRate((side === "pub" ? pubRate : priRate) ?? 0)}` : " 未配置"}
                  </button>
                );
              })}
            </div>
            {error ? <p className="mt-1 text-[11px] text-destructive">{error}</p> : null}
          </div>
          <div className="rounded-[8px] bg-secondary px-3.5 py-2.5 text-[10px] leading-[1.7] text-muted-foreground">
            <p>政策费率：<span className="font-semibold text-foreground">{rate !== null ? formatRate(rate) : "—"}</span></p>
            <p>计算基数：<span className="font-semibold text-foreground">{formatWan(baseAmountWan)} 万</span></p>
            <p className={state.status === "ready" && matched ? "text-[#8a5300]" : "text-destructive"}>{hint}</p>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className={cn("flex items-center gap-2 rounded-[8px] border border-border px-3 py-2 text-[10px]", (!subRate || form.side !== "pub") && "opacity-60")}>
            <Checkbox
              checked={form.pubSubsidy && form.side === "pub"}
              disabled={!subRate || form.side !== "pub"}
              onChange={(event) => onChange({ pubSubsidy: event.target.checked })}
            />
            对公补贴{subRate ? ` ${formatRate(subRate)}` : " 未配置"}
          </label>
          <label className={cn("flex items-center gap-2 rounded-[8px] border border-border px-3 py-2 text-[10px]", !stageEnabled && "opacity-60")}>
            <Checkbox
              checked={form.stageApplied && stageEnabled}
              disabled={!stageEnabled}
              onChange={(event) => onChange({ stageApplied: event.target.checked })}
            />
            阶段政策{stageEnabled ? ` ${stageMode === "amount" ? `${formatWan(stageValue ?? 0)} 万` : formatRate(stageValue ?? 0)}` : " 未配置"}
          </label>
          <label className={cn("flex items-center gap-2 rounded-[8px] border border-border px-3 py-2 text-[10px]", !specialEnabled && "opacity-60")}>
            <Checkbox
              checked={form.specialApplied && specialEnabled}
              disabled={!specialEnabled}
              onChange={(event) => onChange({ specialApplied: event.target.checked })}
            />
            特别政策{specialEnabled ? ` ${specialMode === "amount" ? `${formatWan(specialValue ?? 0)} 万` : formatRate(specialValue ?? 0)}` : " 未配置"}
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
      </div>
    </OrderPanel>
  );
}
