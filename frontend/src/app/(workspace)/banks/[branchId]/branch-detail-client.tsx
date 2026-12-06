"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, History, PencilLine } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { BankDrawer } from "@/components/custom/banks/bank-drawer";
import { PolicyDrawer } from "@/components/custom/banks/policy-drawer";
import {
  formatCompanyRates,
  formatEffective,
  formatMonthDay,
  formatPolicyValue,
  formatRate,
  levelLabel,
  tierRangeLabel,
  topRate,
} from "@/components/custom/banks/bank-utils";
import { InfoTab, OfficersTab, PolicyTab, StatusPill, rateLine } from "@/components/custom/banks/detail-tabs";
import { OfficerDrawer } from "@/components/custom/officers/officer-drawer";
import { useToast } from "@/components/custom/toast";
import type {
  BankRosterItem,
  BranchDetailResponse,
  PolicyVersionResponse,
} from "@/lib/api/banks";
import type { LoanOfficerResponse } from "@/lib/api/loan-officers";

export type BranchDrawerKind = "branch" | "policy" | "officer";

type TabId = "policy" | "officers" | "info";

const TABS: { id: TabId; label: string }[] = [
  { id: "policy", label: "政策管理" },
  { id: "officers", label: "信贷员" },
  { id: "info", label: "基础信息" },
];

export function BranchDetailClient({
  branch,
  policies,
  officers,
  roster,
  permissions,
  initialDrawer,
  initialOfficer,
}: {
  branch: BranchDetailResponse;
  policies: PolicyVersionResponse[] | null;
  officers: LoanOfficerResponse[] | null;
  roster: BankRosterItem[];
  permissions: string[];
  initialDrawer: BranchDrawerKind | null;
  initialOfficer: LoanOfficerResponse | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [, startTransition] = useTransition();
  const [tab, setTab] = useState<TabId>("policy");
  const [drawer, setDrawer] = useState<BranchDrawerKind | null>(initialDrawer);
  const [editingOfficer, setEditingOfficer] = useState<LoanOfficerResponse | null>(initialOfficer);

  const canUpdateBranch = permissions.includes("bank.branch.update");
  const canUpdatePolicy = permissions.includes("bank.policy.update");
  const canCreateOfficer = permissions.includes("bank.loan_officer.create");
  const canUpdateOfficer = permissions.includes("bank.loan_officer.update");

  const versions = useMemo(
    () => (policies ? [...policies].sort((a, b) => b.version_no - a.version_no) : []),
    [policies],
  );
  const current =
    versions.find((version) => version.is_current) ??
    versions[0] ??
    (branch.current_policy ? { ...branch.current_policy, rate_tiers: null } : null);
  const timeline = versions.slice(0, 3);
  const currentTiers = current?.rate_tiers ?? [];
  const hasTiers = currentTiers.length > 0;
  const heroRates = {
    pub: topRate(currentTiers, "pub_rate") ?? current?.pub_rate ?? null,
    pri: topRate(currentTiers, "pri_rate") ?? current?.pri_rate ?? null,
    sub: topRate(currentTiers, "sub_rate") ?? current?.sub_rate ?? null,
  };
  const heroCompany = {
    pub: topRate(currentTiers, "company_pub_rate") ?? current?.company_pub_rate ?? null,
    pri: topRate(currentTiers, "company_pri_rate") ?? current?.company_pri_rate ?? null,
    sub: topRate(currentTiers, "company_sub_rate") ?? current?.company_sub_rate ?? null,
  };
  const tierNote = hasTiers ? `分 ${currentTiers.length} 档最高 · ${tierRangeLabel(currentTiers)}` : null;
  // 列表最多取 100 人，统计必须用后端汇总值，否则大机构会少算。
  const activeTotal = branch.officer_stats.active;
  const leftTotal = branch.officer_stats.left;

  function writeDrawerParam(kind: BranchDrawerKind | null, id?: number | null) {
    const url = new URL(window.location.href);
    if (kind) {
      url.searchParams.set("drawer", kind);
      if (id) url.searchParams.set("id", String(id));
      else url.searchParams.delete("id");
    } else {
      url.searchParams.delete("drawer");
      url.searchParams.delete("id");
    }
    window.history.replaceState(null, "", url.toString());
  }

  function openDrawer(kind: BranchDrawerKind, id?: number | null) {
    writeDrawerParam(kind, id ?? null);
    setDrawer(kind);
    if (kind === "officer" && id) {
      const found = officers?.find((item) => item.id === id) ?? null;
      setEditingOfficer(found);
    }
    if (kind === "officer" && !id) setEditingOfficer(null);
  }

  function closeDrawer() {
    writeDrawerParam(null);
    setDrawer(null);
    setEditingOfficer(null);
  }

  function handleSaved(message: string) {
    closeDrawer();
    toast({ title: message });
    startTransition(() => router.refresh());
  }

  return (
    <div className="flex flex-col gap-3.5">
      <Link
        href="/banks"
        className="inline-flex items-center gap-1.5 self-start text-[10.5px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-3" />
        返回银行名册
      </Link>

      <header className="flex flex-wrap items-center gap-3.5">
        <span
          aria-hidden="true"
          className="flex size-[46px] items-center justify-center rounded-[11px] border border-primary-border bg-primary-soft text-[15px] font-bold text-primary-text"
        >
          {branch.bank.short_name.slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[25px] leading-tight font-bold tracking-[-0.02em]">
              {branch.bank.name} · {branch.name}
            </h1>
            <StatusPill status={branch.status} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-muted-foreground">
            <span>{branch.full_name}</span>
            <span aria-hidden="true">|</span>
            <span>机构层级 {levelLabel(branch.level)}</span>
            <span aria-hidden="true">|</span>
            <span>
              {branch.city} · {branch.district}
            </span>
            <span aria-hidden="true">|</span>
            <span>
              在职 {activeTotal} 人 · 离职 {leftTotal} 人
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton
            variant="secondary"
            onClick={() => router.push(`/banks/policies?branch_id=${branch.id}`)}
          >
            <History aria-hidden="true" />
            版本记录
          </ActionButton>
          {canUpdateBranch ? (
            <ActionButton variant="secondary" onClick={() => openDrawer("branch", branch.id)}>
              <PencilLine aria-hidden="true" />
              编辑信息
            </ActionButton>
          ) : null}
          {canUpdatePolicy ? (
            <ActionButton onClick={() => openDrawer("policy", branch.id)}>
              <PencilLine aria-hidden="true" />
              更新政策
            </ActionButton>
          ) : null}
        </div>
      </header>

      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <h2 className="text-[13px] font-bold">返点、结算与政策</h2>
          <span className="rounded-[3px] bg-primary-soft px-1.5 py-px text-[8.5px] font-semibold text-primary-text">
            核心口径
          </span>
          {current ? (
            <span className="text-[9.5px] tabular-nums text-muted-foreground">
              V{current.version_no} · {current.effective_from} 生效
            </span>
          ) : (
            <span className="text-[9.5px] text-text-faint">尚未发布政策</span>
          )}
          {hasTiers ? (
            <span className="rounded-[3px] border border-primary-border bg-primary-soft px-1.5 py-px text-[8.5px] font-semibold text-primary-text">
              按揭分档 · {currentTiers.length} 档
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-2 text-[10px]">
            <button
              type="button"
              onClick={() => router.push(`/banks/policies?branch_id=${branch.id}`)}
              className="text-primary-text hover:underline"
            >
              版本记录
            </button>
            <span className="text-border" aria-hidden="true">|</span>
            {canUpdatePolicy ? (
              <button
                type="button"
                onClick={() => openDrawer("policy", branch.id)}
                className="font-semibold text-primary-text hover:underline"
              >
                更新
              </button>
            ) : (
              <span className="text-text-faint">更新</span>
            )}
          </div>
        </div>

        {current ? (
          <>
            <div className="grid grid-cols-1 border-t border-divider-users sm:grid-cols-3">
              <div className="border-divider-users px-4 py-3 sm:border-r">
                <p className="text-[9.5px] text-muted-foreground">对公返点 · 员工端</p>
                <p className="mt-1 text-[30px] leading-none font-bold tabular-nums text-primary-text">
                  {formatRate(heroRates.pub)}
                </p>
                <p className="mt-1 text-[9px] text-text-faint">
                  {tierNote ?? (current.pub_rate ? "按对公业务口径计提" : "该机构暂未提供对公口径")}
                </p>
              </div>
              <div className="border-t border-divider-users px-4 py-3 sm:border-t-0 sm:border-r">
                <p className="text-[9.5px] text-muted-foreground">对私返点 · 员工端</p>
                <p className="mt-1 text-[30px] leading-none font-bold tabular-nums text-primary-text">
                  {formatRate(heroRates.pri)}
                </p>
                <p className="mt-1 text-[9px] text-text-faint">
                  {tierNote ?? (current.pri_rate ? "按对私业务口径计提" : "该机构暂未提供对私口径")}
                </p>
              </div>
              <div className="border-t border-divider-users px-4 py-3 sm:border-t-0">
                <p className="text-[9.5px] text-muted-foreground">对公补贴 · 员工端</p>
                <p className="mt-1 text-[30px] leading-none font-bold tabular-nums text-primary-text">
                  {formatRate(heroRates.sub)}
                </p>
                <p className="mt-1 text-[9px] text-text-faint">
                  {tierNote ?? (current.sub_rate ? "按对公补贴口径计提" : "该机构暂未提供补贴")}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-divider-users bg-surface-raised px-4 py-2.5">
              <span className="text-[9px] font-semibold text-status-production-foreground">
                公司结算 · 银行 → 公司
              </span>
              <span className="text-[9px] text-text-faint">与员工端独立入账</span>
              <span className="ml-auto text-[11px] tabular-nums text-status-production-foreground">
                对公 {formatRate(heroCompany.pub)} · 对私 {formatRate(heroCompany.pri)} · 补贴{" "}
                {formatRate(heroCompany.sub)}
              </span>
            </div>

            <div className="grid grid-cols-1 border-t border-divider-users sm:grid-cols-2">
              <div className="border-divider-users px-4 py-3 sm:border-r">
                <p className="flex items-center gap-1.5 text-[9px] text-muted-foreground">
                  阶段性政策
                  <span className="rounded-[3px] bg-primary-soft px-1 py-px text-[8px] text-primary-text">
                    按单勾选
                  </span>
                </p>
                <p className="mt-1 text-[15px] font-semibold tabular-nums">
                  {formatPolicyValue(current.stage_mode, current.stage_value)}
                </p>
                <p className="mt-1 min-h-[14px] text-[9px] leading-relaxed text-text-faint">
                  {current.stage_note || "签单确认时由跟单人勾选，写入订单快照"}
                </p>
              </div>
              <div className="border-t border-divider-users px-4 py-3 sm:border-t-0">
                <p className="flex items-center gap-1.5 text-[9px] text-muted-foreground">
                  特别政策
                  <span className="rounded-[3px] bg-status-mock px-1 py-px text-[8px] text-status-mock-foreground">
                    跨年 / 临时
                  </span>
                </p>
                <p className="mt-1 text-[15px] font-semibold tabular-nums">
                  {formatPolicyValue(current.special_mode, current.special_value)}
                </p>
                <p className="mt-1 min-h-[14px] text-[9px] leading-relaxed text-text-faint">
                  {current.special_note || "与阶段政策分别勾选，可同时结算"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-start gap-3 border-t border-divider-users px-4 py-2.5">
              <div className="w-[170px]">
                <p className="text-[9px] text-muted-foreground">执行时间</p>
                <p className="mt-0.5 text-[10.5px] font-semibold tabular-nums">
                  {formatEffective(current.effective_from, current.effective_to)}
                </p>
              </div>
              <div className="min-w-[220px] flex-1">
                <p className="text-[9px] text-muted-foreground">叠加与口径</p>
                <p className="mt-0.5 text-[9.5px] leading-relaxed text-muted-foreground">
                  员工端返点给销售，公司端返点归公司结算；阶段/特别政策按签单勾选叠加。
                </p>
              </div>
            </div>
          </>
        ) : (
          <div className="border-t border-divider-users px-4 py-8 text-center">
            <p className="text-[12px] font-semibold">该机构还没有政策版本</p>
            <p className="mt-1 text-[10.5px] text-muted-foreground">
              发布首版后，名册与报单会按签单确认日匹配对应口径。
            </p>
            {canUpdatePolicy ? (
              <ActionButton size="sm" className="mt-3" onClick={() => openDrawer("policy", branch.id)}>
                发布首版政策
              </ActionButton>
            ) : null}
          </div>
        )}
      </section>

      <div className="grid gap-3.5 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,1fr)]">
        <div className="min-w-0">
          <div
            role="tablist"
            aria-label="机构详情分区"
            className="mb-2 flex items-center gap-1 border-b border-border"
          >
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={`panel-${item.id}`}
                onClick={() => setTab(item.id)}
                className={[
                  "-mb-px border-b-2 px-3 py-2 text-[11.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                  tab === item.id
                    ? "border-primary text-primary-text"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div role="tabpanel" id="panel-policy" aria-labelledby="tab-policy" hidden={tab !== "policy"}>
            <PolicyTab
              policies={policies}
              versions={versions}
              branchId={branch.id}
              onRetry={() => router.refresh()}
            />
          </div>

          <div role="tabpanel" id="panel-officers" aria-labelledby="tab-officers" hidden={tab !== "officers"}>
            <OfficersTab
              officers={officers}
              leftTotal={leftTotal}
              canCreateOfficer={canCreateOfficer}
              canUpdateOfficer={canUpdateOfficer}
              onOpenOfficer={(id) => openDrawer("officer", id)}
              onRetry={() => router.refresh()}
            />
          </div>

          <div role="tabpanel" id="panel-info" aria-labelledby="tab-info" hidden={tab !== "info"}>
            <InfoTab branch={branch} />
          </div>
        </div>

        <aside className="min-w-0 space-y-3">
          <section className="rounded-[10px] border border-border bg-card">
            <div className="flex items-center gap-2 border-b border-divider-users px-4 py-3">
              <h2 className="text-[12px] font-bold">版本记录</h2>
              <span className="rounded-full bg-secondary px-1.5 py-px text-[9px] tabular-nums text-muted-foreground">
                V{current?.version_no ?? 0} 共 {versions.length} 版
              </span>
              <button
                type="button"
                onClick={() => router.push(`/banks/policies?branch_id=${branch.id}`)}
                className="ml-auto text-[10px] font-semibold text-primary-text hover:underline"
              >
                查看全部版本
              </button>
            </div>
            <ol className="px-4 py-3">
              {timeline.length === 0 ? (
                <li className="text-[10.5px] text-muted-foreground">暂无版本记录。</li>
              ) : (
                timeline.map((version, index) => (
                  <li key={version.id} className="relative flex gap-2.5 pb-3 last:pb-0">
                    <span className="relative flex w-2 shrink-0 justify-center">
                      <span
                        aria-hidden="true"
                        className={[
                          "mt-1 size-2 rounded-full",
                          version.is_current ? "bg-primary" : "bg-status-planned",
                        ].join(" ")}
                      />
                      {index < timeline.length - 1 ? (
                        <span
                          aria-hidden="true"
                          className="absolute top-3 bottom-0 w-px bg-border"
                        />
                      ) : null}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-semibold">
                        V{version.version_no}{" "}
                        {version.is_current ? "生效" : version.status === "stopped" ? "停止" : "待生效"}
                        <span className="ml-1 font-normal text-muted-foreground">
                          · {rateLine(version)}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[9px] tabular-nums text-text-faint">
                        {version.effective_from} 起 · {version.published_by_name ?? "—"}{" "}
                        {formatMonthDay(version.published_at)} 发布
                      </p>
                    </div>
                  </li>
                ))
              )}
            </ol>
            <div className="mx-4 mb-3 rounded-[6px] bg-surface-raised px-2.5 py-2 text-[9px] leading-relaxed text-muted-foreground">
              返点以千分之计，阶段/特别政策按元/单或千分之计。更新政策 = 发布新版本，旧版在生效日前一天停止并留档；订单按签单确认日对应版本结算。
            </div>
          </section>

          <section className="rounded-[10px] border border-border bg-card px-4 py-3">
            <h2 className="text-[11px] font-bold">口径说明</h2>
            <p className="mt-1.5 text-[9.5px] leading-relaxed text-muted-foreground">
              员工端与公司端返点分别按千分比计提，互不影响；阶段/特别政策按金额或比例结算，可叠加的规则写在适用说明里。名册上的「—」表示该机构没有提供这一项，不是 0。
            </p>
          </section>
        </aside>
      </div>

      <BankDrawer
        open={drawer === "branch"}
        mode="branch-edit"
        banks={roster}
        branch={branch}
        onClose={closeDrawer}
        onSaved={handleSaved}
      />
      <PolicyDrawer
        open={drawer === "policy"}
        branchId={branch.id}
        branch={branch}
        onClose={closeDrawer}
        onSaved={handleSaved}
      />
      <OfficerDrawer
        open={drawer === "officer"}
        mode={editingOfficer ? "edit" : "create"}
        officer={editingOfficer}
        branches={roster}
        defaultBranchId={branch.id}
        lockBranch={!editingOfficer}
        onClose={closeDrawer}
        onSaved={handleSaved}
      />
    </div>
  );
}
