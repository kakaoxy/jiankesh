"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, PencilLine } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { formatRate, formatWan, topRate } from "@/components/custom/banks/bank-utils";
import { PolicyDrawer } from "@/components/custom/banks/policy-drawer";
import { PolicyMatrix } from "@/components/custom/banks/policy-matrix";
import { BranchCombobox, type BranchOption } from "@/components/custom/orders/branch-combobox";
import { ErrorState } from "@/components/custom/empty-state";
import { PageHeader } from "@/components/custom/page-header";
import { useToast } from "@/components/custom/toast";
import { fetchPolicies, resolvePolicy } from "@/lib/api/banks";
import type {
  BankRosterItem,
  PolicyResolveResponse,
  PolicyVersionResponse,
} from "@/lib/api/banks";

type Props = {
  items: BankRosterItem[];
  rosterFailed: boolean;
  initialBranchId: number | null;
  initialSignDate: string;
  initialPolicies: PolicyVersionResponse[] | null;
  initialResolve: PolicyResolveResponse | null;
  initialLoadFailed: boolean;
  permissions: string[];
};

function resolveHeadline(
  resolved: PolicyResolveResponse | null,
  loading: boolean,
): { text: string; sub: string; tone: "current" | "history" | "none" } {
  if (loading) return { text: "正在匹配…", sub: "按签单确认日查找对应版本", tone: "none" };
  if (!resolved) return { text: "—", sub: "选择机构与签单日查看适用版本", tone: "none" };
  if (resolved.matched) {
    const status = resolved.matched.status;
    const current = status === "effective";
    const tone = current ? ("current" as const) : ("history" as const);
    const versionLabel =
      status === "effective" ? "现行版本" : status === "pending" ? "待生效版本" : "历史版本";
    if (resolved.reason === "amount_required") {
      return {
        text: `V${resolved.matched.version_no} · 需填写按揭金额`,
        sub: "该版本按按揭金额分档，填写金额后匹配具体档位",
        tone,
      };
    }
    if (resolved.reason === "below_min_amount") {
      return {
        text: `V${resolved.matched.version_no} · 低于最低档`,
        sub: resolved.message,
        tone,
      };
    }
    const matchedTier = resolved.matched_tier;
    return {
      text: `V${resolved.matched.version_no} · ${versionLabel}`,
      sub: `${resolved.matched.effective_from} → ${resolved.matched.effective_to ?? "现在"} · 共 ${resolved.version_count} 版${
        matchedTier ? ` · 命中 ≥${formatWan(matchedTier.min_amount)} 万` : ""
      }`,
      tone,
    };
  }
  return {
    text:
      resolved.reason === "before_first"
        ? "建档前，无适用口径"
        : resolved.reason === "no_version"
          ? "该机构暂无政策版本"
          : "该日无适用版本",
    sub: resolved.next_effective_from
      ? `下一版 ${resolved.next_effective_from} 生效`
      : resolved.message,
    tone: "none",
  };
}

export function PoliciesClient({
  items,
  rosterFailed,
  initialBranchId,
  initialSignDate,
  initialPolicies,
  initialResolve,
  initialLoadFailed,
  permissions,
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [, startTransition] = useTransition();
  const [branchId, setBranchId] = useState<number | null>(initialBranchId);
  const [signDate, setSignDate] = useState(initialSignDate);
  const [versions, setVersions] = useState<PolicyVersionResponse[] | null>(initialPolicies);
  const [resolved, setResolved] = useState<PolicyResolveResponse | null>(initialResolve);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [loadingResolve, setLoadingResolve] = useState(false);
  const [failed, setFailed] = useState(initialLoadFailed);
  const [policyOpen, setPolicyOpen] = useState(false);
  const requestRef = useRef(0);

  const canUpdatePolicy = permissions.includes("bank.policy.update");
  const selected = items.find((item) => item.branch_id === branchId) ?? null;
  // 机构较多时用输入筛选替代长下拉；选择后沿用原有加载与 URL 同步逻辑。
  const branchOptions: BranchOption[] = items.map((item) => ({
    id: String(item.branch_id),
    shortName: item.bank_short_name || item.bank_name,
    branch: item.branch_name,
    fullName: item.full_name,
    region: [item.city, item.district].filter(Boolean).join(" · ") || "未填写",
  }));
  const current = versions?.find((version) => version.status === "effective") ?? null;
  const pending = versions?.find((version) => version.status === "pending") ?? null;

  function syncParam(nextBranch: number | null, nextDate: string) {
    const url = new URL(window.location.href);
    if (nextBranch) url.searchParams.set("branch_id", String(nextBranch));
    else url.searchParams.delete("branch_id");
    url.searchParams.set("sign_date", nextDate);
    window.history.replaceState(null, "", url.toString());
  }

  async function load(nextBranch: number | null, nextDate: string, withVersions: boolean) {
    if (!nextBranch) return;
    const token = ++requestRef.current;
    if (withVersions) setLoadingVersions(true);
    setLoadingResolve(true);
    setFailed(false);
    try {
      const [list, nextResolve] = await Promise.all([
        withVersions ? fetchPolicies(nextBranch) : Promise.resolve(null),
        resolvePolicy(nextBranch, nextDate),
      ]);
      if (token !== requestRef.current) return;
      if (list) {
        setVersions([...list.items].sort((a, b) => b.version_no - a.version_no));
      }
      setResolved(nextResolve);
    } catch {
      if (token === requestRef.current) {
        setFailed(true);
        // 解析失败后不能继续用旧日期的 matched 展示“该日适用”。
        setResolved(null);
      }
    } finally {
      if (token === requestRef.current) {
        setLoadingVersions(false);
        setLoadingResolve(false);
      }
    }
  }

  function handleBranchChange(next: number) {
    setBranchId(next);
    setVersions([]);
    syncParam(next, signDate);
    void load(next, signDate, true);
  }

  function handleDateChange(next: string) {
    if (!next) return;
    setSignDate(next);
    syncParam(branchId, next);
    // 切机构后立刻改日期时，版本列表可能还在加载（versions 被清空）：
    // 此时必须补拉版本，否则本次请求会作废上一个请求，矩阵永远停在 0 版。
    void load(branchId, next, !versions || versions.length === 0);
  }

  function retry() {
    void load(branchId, signDate, true);
  }

  function handlePolicySaved(message: string) {
    setPolicyOpen(false);
    toast({ title: message });
    void load(branchId, signDate, true);
    startTransition(() => router.refresh());
  }

  const headline = resolveHeadline(resolved, loadingResolve);

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <Link
          href="/banks"
          className="inline-flex items-center gap-1.5 text-[10.5px] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden="true" className="size-3" />
          返回合作银行
        </Link>
      </div>

      <PageHeader
        eyebrow="POLICY VERSIONS"
        title="政策版本：一版一屏"
        description="每次更新政策会发布一版完整口径，旧版同日停止、留档只读。每列就是一个时期的全部政策，不再分散在变更记录里。"
        actions={
          <>
            <ActionButton variant="secondary" onClick={() => router.push("/banks")}>
              返回合作银行
            </ActionButton>
            {canUpdatePolicy && branchId ? (
              <ActionButton onClick={() => setPolicyOpen(true)}>
                <PencilLine aria-hidden="true" />
                更新政策
              </ActionButton>
            ) : null}
          </>
        }
      />

      {items.length === 0 ? (
        rosterFailed ? (
          <ErrorState
            title="合作银行加载失败"
            description="机构选项暂不可用，请稍后重试。"
            onRetry={() => router.refresh()}
          />
        ) : (
        <div className="rounded-[10px] border border-border bg-card p-10 text-center">
          <p className="text-[14px] font-bold">还没有合作机构</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            先在合作银行名册建档，再回来查看政策版本。
          </p>
          <Link
            href="/banks"
            className="mt-3 inline-block text-[11.5px] font-semibold text-primary-text hover:underline"
          >
            去合作银行 →
          </Link>
        </div>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-border bg-card px-4 py-3">
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-semibold text-muted-foreground">银行 · 机构</span>
              <BranchCombobox
                id="policy-branch"
                ariaLabel="选择合作机构"
                branches={branchOptions}
                value={branchId ? String(branchId) : null}
                onChange={(next) => {
                  if (next) handleBranchChange(Number(next));
                }}
                clearable={false}
                placeholder="输入银行或机构搜索"
              />
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[9px] font-semibold text-muted-foreground">订单签单确认日</span>
              <input
                type="date"
                aria-label="订单签单确认日"
                value={signDate}
                onChange={(event) => handleDateChange(event.target.value)}
                className="h-[34px] w-[150px] rounded-[6px] border border-input bg-card px-2.5 text-xs tabular-nums text-foreground focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/12 focus-visible:outline-none"
              />
            </label>

            <div className="min-w-[170px] border-l border-divider-users pl-3">
              <p className="text-[9px] text-muted-foreground">该日期适用</p>
              <p
                className={[
                  "mt-1 text-[13px] font-bold tabular-nums",
                  headline.tone === "current"
                    ? "text-status-production-foreground"
                    : headline.tone === "history"
                      ? "text-primary-text"
                      : "text-muted-foreground",
                ].join(" ")}
              >
                {headline.text}
              </p>
              <p className="mt-0.5 text-[9px] tabular-nums text-text-faint">{headline.sub}</p>
            </div>

            {canUpdatePolicy ? (
              <button
                type="button"
                onClick={() => setPolicyOpen(true)}
                className="ml-auto pb-1 text-[10.5px] font-semibold text-primary-text hover:underline"
              >
                更新政策 →
              </button>
            ) : null}
          </div>

          <section className="overflow-hidden rounded-[10px] border border-border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b border-divider-users px-4 py-3">
              <h2 className="text-[12px] font-bold">版本平铺</h2>
              <span className="text-[9.5px] text-text-faint">
                {selected ? `${selected.bank_name} · ${selected.branch_name}` : "—"}
              </span>
              <span className="rounded-full bg-secondary px-1.5 py-px text-[9px] tabular-nums text-muted-foreground">
                共 {versions?.length ?? 0} 版
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-3 text-[9px] text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span className="size-2 rounded-[2px] bg-status-production" aria-hidden="true" />
                  生效中
                </span>
                <span className="flex items-center gap-1">
                  <span className="size-2 rounded-[2px] bg-secondary" aria-hidden="true" />
                  已停止留档
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className="size-2 rounded-[2px] border border-primary-border bg-primary-soft"
                    aria-hidden="true"
                  />
                  该日适用
                </span>
              </div>
            </div>

            {failed ? (
              <div
                role="alert"
                className="mb-3 flex items-center justify-between gap-3 rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2"
              >
                <p className="text-[10.5px] text-primary-text">
                  该签单日适用政策解析失败，当前不显示“该日适用”高亮。
                </p>
                <ActionButton variant="secondary" onClick={retry}>
                  重试
                </ActionButton>
              </div>
            ) : null}
            {failed && !versions ? (
              <ErrorState
                title="政策版本加载失败"
                description="名册与机构选择不受影响，可重试当前机构。"
                onRetry={retry}
              />
            ) : (
              <PolicyMatrix
                versions={versions ?? []}
                matchedId={resolved?.matched?.id ?? null}
                loading={loadingVersions}
              />
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-divider-users px-4 py-2.5 text-[9.5px] text-text-faint">
              <span>
                版本发布后不可修改：口径写错也只能再发一版纠正，旧版保留原样。订单结算按签单确认日落到的那一版，不随之后更新变动。
              </span>
              {canUpdatePolicy ? (
                <button
                  type="button"
                  onClick={() => setPolicyOpen(true)}
                  className="ml-auto text-[10.5px] font-semibold text-primary-text hover:underline"
                >
                  去更新现行政策 →
                </button>
              ) : null}
            </div>
          </section>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-[10px] border border-border bg-card px-4 py-3">
              <h2 className="text-[11.5px] font-bold">「更新政策」怎么发生</h2>
              <p className="mt-1 text-[9.5px] text-text-faint">
                每次更新只新增一版，旧版自动停止，不覆盖历史。
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-[7px] border border-border bg-surface-raised px-2.5 py-2">
                  <p className="text-[8.5px] font-semibold text-text-faint">A · 现行</p>
                  <p className="mt-1 text-[10.5px] font-bold">
                    {current
                      ? current.rate_tiers && current.rate_tiers.length > 0
                        ? `V${current.version_no} · 分 ${current.rate_tiers.length} 档 · 对公最高 ${formatRate(topRate(current.rate_tiers, "pub_rate"))}`
                        : `V${current.version_no} · 对公 ${formatRate(current.pub_rate)}`
                      : pending
                        ? `V${pending.version_no} · 待生效 ${pending.effective_from}`
                        : "—"}
                  </p>
                  <p className="mt-0.5 text-[8.5px] text-text-faint">名册与报单正在使用</p>
                </div>
                <div className="rounded-[7px] border border-border bg-surface-raised px-2.5 py-2">
                  <p className="text-[8.5px] font-semibold text-text-faint">B · 更新</p>
                  <p className="mt-1 text-[10.5px] font-bold">填返点或分档规则</p>
                  <p className="mt-0.5 text-[8.5px] text-text-faint">写清生效日与变更说明</p>
                </div>
                <div className="rounded-[7px] border border-status-production-foreground/25 bg-status-production px-2.5 py-2">
                  <p className="text-[8.5px] font-semibold text-status-production-foreground">
                    C · 结果
                  </p>
                  <p className="mt-1 text-[10.5px] font-bold text-status-production-foreground">
                    {current
                      ? `V${current.version_no + 1} 生效 · V${current.version_no} 停止`
                      : pending
                        ? `V${pending.version_no} 待生效`
                        : "发布首版"}
                  </p>
                  <p className="mt-0.5 text-[8.5px] text-status-production-foreground/80">
                    旧版留档只读
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-[10px] border border-border bg-card px-4 py-3">
              <h2 className="text-[11.5px] font-bold">结算与对账</h2>
              <ul className="mt-2 space-y-1.5 text-[9.5px] leading-relaxed text-muted-foreground">
                <li>· 签单确认日落在哪一版，结算就按哪一版，不随之后更新变动。</li>
                <li>· 分档版本再按签单确认的按揭金额落档，边界金额归较高档。</li>
                <li>· 已生成结算单不因政策更新改算；差异走调整单留痕。</li>
                <li>· 签单日早于首版生效日，显示「建档前，无适用口径」。</li>
                <li>· 跨年回看选机构 + 日期，对应列直接高亮。</li>
              </ul>
            </section>
          </div>
        </>
      )}

      <PolicyDrawer
        open={policyOpen}
        branchId={branchId}
        onClose={() => setPolicyOpen(false)}
        onSaved={handlePolicySaved}
      />

      <p className="flex items-center gap-1 text-[9px] text-text-faint">
        <ArrowUpRight aria-hidden="true" className="size-3" />
        政策版本按签单确认日匹配；返回名册可查看每行当前执行口径。
      </p>
    </div>
  );
}
