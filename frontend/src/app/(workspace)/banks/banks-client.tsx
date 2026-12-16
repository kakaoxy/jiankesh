"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, PencilLine, Users } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { BankDrawer } from "@/components/custom/banks/bank-drawer";
import { InstitutionRail } from "@/components/custom/banks/institution-rail";
import { MetricStrip } from "@/components/custom/banks/metric-strip";
import { PolicyDrawer } from "@/components/custom/banks/policy-drawer";
import { RosterTable } from "@/components/custom/banks/roster-table";
import { formatMonthDay, formatRate } from "@/components/custom/banks/bank-utils";
import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import { SearchInput } from "@/components/custom/form-controls";
import { OfficerDrawer } from "@/components/custom/officers/officer-drawer";
import { PageHeader } from "@/components/custom/page-header";
import { useToast } from "@/components/custom/toast";
import { fetchBranch } from "@/lib/api/banks";
import type { BankRosterItem, BankRosterResponse, BranchDetailResponse } from "@/lib/api/banks";

export type BanksDrawerKind = "bank" | "branch" | "policy" | "officer";

type Props = {
  roster: BankRosterResponse | null;
  rosterFailed: boolean;
  permissions: string[];
  initialDrawer: BanksDrawerKind | null;
  initialDrawerId: number | null;
  initialBranch: BranchDetailResponse | null;
  initialBankId: number | null;
  initialBranchId: number | null;
};

export function BanksClient({
  roster,
  permissions,
  initialDrawer,
  initialDrawerId,
  initialBranch,
  initialBankId,
  initialBranchId,
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [, startTransition] = useTransition();
  const items = useMemo(() => roster?.items ?? [], [roster]);
  const summary = roster?.summary ?? null;
  const unassignedBanks = roster?.unassigned_banks ?? [];

  const firstOfBank = initialBankId
    ? items.find((item) => item.bank_id === initialBankId)
    : undefined;
  const initialSelection =
    (initialBranchId && items.some((item) => item.branch_id === initialBranchId)
      ? initialBranchId
      : null) ??
    firstOfBank?.branch_id ??
    null;

  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(initialSelection);
  const [query, setQuery] = useState("");
  const [drawer, setDrawer] = useState<BanksDrawerKind | null>(initialDrawer);
  const [drawerId, setDrawerId] = useState<number | null>(initialDrawerId);
  const [drawerBankId, setDrawerBankId] = useState<number | null>(initialBankId);
  const [branchMode, setBranchMode] = useState<"create" | "edit">(
    initialDrawer === "branch" && initialDrawerId ? "edit" : "create",
  );
  const [editingBranch, setEditingBranch] = useState<BranchDetailResponse | null>(initialBranch);

  const selected = items.find((item) => item.branch_id === selectedBranchId) ?? null;
  const filtered = useMemo(() => {
    const scoped = selectedBranchId
      ? items.filter((item) => item.branch_id === selectedBranchId)
      : items;
    const keyword = query.trim().toLocaleLowerCase();
    if (!keyword) return scoped;
    return scoped.filter((item) =>
      [
        item.bank_name,
        item.bank_short_name,
        item.branch_name,
        item.full_name,
        item.district,
        item.company_pub_rate,
        item.company_pri_rate,
        item.company_sub_rate,
        item.stage_note,
        item.special_note,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase()
        .includes(keyword),
    );
  }, [items, query, selectedBranchId]);

  const zeroOfficer = items.find((item) => item.officers_active === 0) ?? null;
  const canCreateBank = permissions.includes("bank.branch.create");
  const canUpdateBranch = permissions.includes("bank.branch.update");
  const canUpdatePolicy = permissions.includes("bank.policy.update");
  const canCreateOfficer = permissions.includes("bank.loan_officer.create");

  function writeDrawerParam(kind: BanksDrawerKind | null, id?: number | null) {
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

  function openDrawer(kind: BanksDrawerKind, id?: number | null, bankId?: number | null) {
    writeDrawerParam(kind, id ?? null);
    setDrawerId(id ?? null);
    setDrawerBankId(kind === "branch" ? (bankId ?? null) : null);
    setDrawer(kind);
    if (kind === "branch") {
      setBranchMode(id ? "edit" : "create");
      if (id) {
        setEditingBranch(null);
        void fetchBranch(id)
          .then(setEditingBranch)
          .catch(() => setEditingBranch(null));
      } else {
        setEditingBranch(null);
      }
    }
  }

  function closeDrawer() {
    writeDrawerParam(null);
    setDrawer(null);
    setDrawerId(null);
    setDrawerBankId(null);
    setEditingBranch(null);
  }

  function handleSaved(message: string) {
    closeDrawer();
    toast({ title: message });
    startTransition(() => router.refresh());
  }

  function openPolicy() {
    if (!selectedBranchId) {
      toast({ title: "请先在左侧选择机构", description: "更新政策按机构发布新版本。" });
      return;
    }
    openDrawer("policy", selectedBranchId);
  }

  const noPermissionAction = !canCreateBank && !canUpdateBranch && !canCreateOfficer;

  const kpiItems = summary
    ? [
        {
          label: "合作银行",
          value: `${summary.bank_count} 家`,
          hint: `覆盖 ${summary.district_count} 个区`,
        },
        {
          label: "对公返点",
          value: `${summary.pub_bank_count} 家`,
          hint: `最高 ${formatRate(summary.max_pub_rate)}`,
        },
        {
          label: "对私返点",
          value: `${summary.pri_bank_count} 家`,
          hint: `最高 ${formatRate(summary.max_pri_rate)}`,
        },
        {
          label: "在职信贷员",
          value: `${summary.officer_active_total} 人`,
          hint: `${summary.covered_branch_count} 家机构有对接人`,
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        eyebrow="PARTNER BANKS"
        title="合作银行"
        description="一行一家机构，员工端对公/对私、公司端三项返点与奖励直接可见；点开机构维护信贷员与政策口径。"
        actions={
          <>
            <ActionButton variant="secondary" onClick={() => router.push("/officers")}>
              <Users aria-hidden="true" />
              信贷员名册
            </ActionButton>
            <ActionButton variant="secondary" onClick={() => router.push("/banks/policies")}>
              <History aria-hidden="true" />
              版本记录
            </ActionButton>
            {canUpdatePolicy ? (
              <ActionButton
                onClick={openPolicy}
                aria-disabled={!selectedBranchId}
                className={!selectedBranchId ? "opacity-45" : undefined}
              >
                <PencilLine aria-hidden="true" />
                更新政策
              </ActionButton>
            ) : null}
          </>
        }
      />

      {zeroOfficer && canCreateOfficer ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-primary-border bg-primary-soft px-4 py-2.5 text-[13px]">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
          <p className="text-foreground">
            {zeroOfficer.bank_name}
            {zeroOfficer.branch_name}当前 0 名在职信贷员，报单时选不到对接人。
          </p>
          <button
            type="button"
            onClick={() => openDrawer("officer", zeroOfficer.branch_id)}
            className="font-semibold text-primary-text hover:underline"
          >
            去建档 →
          </button>
        </div>
      ) : null}

      {unassignedBanks.length > 0 && canCreateBank ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-primary-border bg-primary-soft px-4 py-2.5 text-[13px]">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
          <p className="text-foreground">
            有 {unassignedBanks.length} 家合作银行尚未建档机构：
            {unassignedBanks.map((bank) => bank.name).join("、")}
            。建档后才会进入名册。
          </p>
          <button
            type="button"
            onClick={() => openDrawer("branch", null, unassignedBanks[0]?.id)}
            className="font-semibold text-primary-text hover:underline"
          >
            去建机构 →
          </button>
        </div>
      ) : null}

      {!roster ? (
        <div className="rounded-[12px] border border-border bg-card">
          <ErrorState
            title="合作银行数据加载失败"
            description="名册暂时取不到，请稍后重试；页面其他入口不受影响。"
            onRetry={() => router.refresh()}
          />
        </div>
      ) : (
        <>
          <MetricStrip items={kpiItems} />

          <BranchFilter
            items={items}
            selectedBranchId={selectedBranchId}
            onSelect={setSelectedBranchId}
            onCreateBank={canCreateBank ? () => openDrawer("bank") : undefined}
            onCreateBranch={canCreateBank ? () => openDrawer("branch") : undefined}
          />

          <div className="grid gap-3 min-[1440px]:grid-cols-[296px_minmax(0,1fr)]">
            <div className="hidden min-[1440px]:block">
              <InstitutionRail
                items={items}
                selectedBranchId={selectedBranchId}
                onSelect={setSelectedBranchId}
                onCreateBank={canCreateBank ? () => openDrawer("bank") : undefined}
                onCreateBranch={canCreateBank ? () => openDrawer("branch") : undefined}
              />
            </div>

            <section
              aria-labelledby="roster-title"
              className="overflow-hidden rounded-[12px] border border-border bg-card"
            >
              <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
                <h2 id="roster-title" className="text-[13px] font-bold">
                  机构名册
                </h2>
                <span className="rounded-full bg-secondary px-1.5 py-px text-[12px] tabular-nums text-muted-foreground">
                  {filtered.length}
                </span>
                <span className="text-[12px] text-text-faint">
                  · {selected ? `${selected.bank_name} · ${selected.branch_name}` : "全部银行 · 全部机构"}
                </span>
                <span className="ml-auto text-[12px] text-text-faint">返点单位 ‰ · 奖励单位 元</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 px-4 pb-2.5">
                <SearchInput
                  value={query}
                  maxLength={64}
                  onChange={(event) => setQuery(event.target.value)}
                  onClear={() => setQuery("")}
                  placeholder="银行 / 机构 / 奖励关键词"
                  label="搜索合作机构"
                  className="w-[240px] max-w-full"
                />
                <span className="text-[12px] text-text-faint">「—」表示该机构未提供该口径</span>
                <span className="ml-auto text-[12px] tabular-nums text-text-faint">
                  最近核对 {formatMonthDay(summary?.updated_at ?? null)}
                </span>
              </div>

              {filtered.length === 0 && items.length === 0 ? (
                <EmptyState
                  variant="table"
                  title="还没有合作机构"
                  description="先新建合作银行，再为它添加第一家机构。"
                  action={
                    canCreateBank ? (
                      <ActionButton size="sm" onClick={() => openDrawer("bank")}>
                        ＋ 新建合作银行
                      </ActionButton>
                    ) : undefined
                  }
                />
              ) : (
                <RosterTable
                  items={filtered}
                  canUpdatePolicy={canUpdatePolicy}
                  onUpdatePolicy={(branchId) => {
                    setSelectedBranchId(branchId);
                    openDrawer("policy", branchId);
                  }}
                  onClearFilters={() => {
                    setQuery("");
                    setSelectedBranchId(null);
                  }}
                />
              )}

              <div className="flex flex-wrap items-center gap-2 border-t border-divider-users px-4 py-2.5 text-[12px] text-text-faint">
                <span>
                  显示 {filtered.length} 家 · 共 {items.length} 家机构
                </span>
                <span className="ml-auto">政策变更只对执行时间之后的签单生效</span>
              </div>
            </section>
          </div>
        </>
      )}

      {noPermissionAction ? (
        <p className="text-[12px] text-text-faint">当前账号仅可查看合作银行与政策，如需维护请联系管理员。</p>
      ) : null}

      <BankDrawer
        open={drawer === "bank" || drawer === "branch"}
        mode={drawer === "bank" ? "bank" : branchMode === "edit" ? "branch-edit" : "branch"}
        banks={items}
        extraBanks={unassignedBanks}
        defaultBankId={drawerBankId}
        branch={editingBranch}
        onClose={closeDrawer}
        onSaved={handleSaved}
      />
      <PolicyDrawer
        open={drawer === "policy"}
        branchId={drawerId ?? selectedBranchId ?? items[0]?.branch_id ?? null}
        onClose={closeDrawer}
        onSaved={handleSaved}
      />
      <OfficerDrawer
        open={drawer === "officer"}
        mode="create"
        branches={items}
        defaultBranchId={drawerId ?? selectedBranchId}
        lockBranch={Boolean(drawerId ?? selectedBranchId)}
        onClose={closeDrawer}
        onSaved={handleSaved}
      />
    </div>
  );
}

function BranchFilter({
  items,
  selectedBranchId,
  onSelect,
  onCreateBank,
  onCreateBranch,
}: {
  items: BankRosterItem[];
  selectedBranchId: number | null;
  onSelect: (branchId: number | null) => void;
  onCreateBank?: () => void;
  onCreateBranch?: () => void;
}) {
  const groups = useMemo(() => {
    const grouped = new Map<number, { name: string; branches: BankRosterItem[] }>();
    for (const item of items) {
      const group = grouped.get(item.bank_id) ?? { name: item.bank_name, branches: [] };
      group.branches.push(item);
      grouped.set(item.bank_id, group);
    }
    return [...grouped.values()];
  }, [items]);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-card px-3 py-2.5 xl:hidden">
      <label htmlFor="branch-filter" className="text-[13px] font-semibold">
        机构
      </label>
      <select
        id="branch-filter"
        value={selectedBranchId ?? ""}
        onChange={(event) => onSelect(event.target.value ? Number(event.target.value) : null)}
        className="h-8 min-w-[200px] flex-1 rounded-[8px] border border-border bg-card px-2 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
      >
        <option value="">全部机构（{items.length}）</option>
        {groups.map((group) => (
          <optgroup key={group.name} label={group.name}>
            {group.branches.map((item) => (
              <option key={item.branch_id} value={item.branch_id}>
                {item.branch_name} · {item.district} · 在职 {item.officers_active}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {onCreateBranch ? (
        <button
          type="button"
          onClick={onCreateBranch}
          className="text-[12px] font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          ＋ 新建机构
        </button>
      ) : null}
      {onCreateBank ? (
        <button
          type="button"
          onClick={onCreateBank}
          className="text-[12px] font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          ＋ 新建银行
        </button>
      ) : null}
    </div>
  );
}
