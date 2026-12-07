"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { formatMonthDay } from "@/components/custom/banks/bank-utils";
import { DataPagination } from "@/components/custom/data-pagination";
import { ErrorState } from "@/components/custom/empty-state";
import { SearchInput, Select } from "@/components/custom/form-controls";
import { MetricStrip } from "@/components/custom/banks/metric-strip";
import { CoverageGrid } from "@/components/custom/officers/coverage-grid";
import { OfficerDrawer } from "@/components/custom/officers/officer-drawer";
import { OfficerTable } from "@/components/custom/officers/officer-table";
import { PageHeader } from "@/components/custom/page-header";
import { useToast } from "@/components/custom/toast";
import type { BankRosterItem } from "@/lib/api/banks";
import type {
  LoanOfficerResponse,
  LoanOfficerStats,
  PaginatedLoanOfficers,
} from "@/lib/api/loan-officers";

type Filters = {
  q: string;
  bank_id: number | null;
  branch_id: number | null;
  status: string;
  page: number;
};

type Props = {
  stats: LoanOfficerStats | null;
  list: PaginatedLoanOfficers | null;
  listFailed: boolean;
  roster: BankRosterItem[];
  rosterUpdatedAt: string | null;
  permissions: string[];
  filters: Filters;
  initialDrawer: "create" | "edit" | null;
  initialOfficer: LoanOfficerResponse | null;
};

const STATUS_CHIPS = [
  { value: "all", label: "全部" },
  { value: "active", label: "在职" },
  { value: "left", label: "离职" },
] as const;

export function OfficersClient({
  stats,
  list,
  listFailed,
  roster,
  rosterUpdatedAt,
  permissions,
  filters,
  initialDrawer,
  initialOfficer,
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(filters.q);
  const [drawer, setDrawer] = useState<"create" | "edit" | null>(initialDrawer);
  const [editingOfficer, setEditingOfficer] = useState<LoanOfficerResponse | null>(initialOfficer);

  const canCreate = permissions.includes("bank.loan_officer.create");
  const canEdit = permissions.includes("bank.loan_officer.update");
  const zeroOfficer = roster.find((item) => item.officers_active === 0) ?? null;
  const total = stats?.total ?? list?.total ?? 0;

  function pushFilters(next: Partial<Filters>) {
    const merged = { ...filters, ...next, page: 1 };
    const params = new URLSearchParams();
    if (merged.q) params.set("q", merged.q);
    if (merged.bank_id) params.set("bank_id", String(merged.bank_id));
    if (merged.branch_id) params.set("branch_id", String(merged.branch_id));
    if (merged.status !== "all") params.set("status", merged.status);
    const search = params.toString();
    startTransition(() => router.push(`/officers${search ? `?${search}` : ""}`, { scroll: false }));
  }

  function submitSearch() {
    pushFilters({ q: query.trim() });
  }

  function clearFilters() {
    setQuery("");
    startTransition(() => router.push("/officers", { scroll: false }));
  }

  function writeDrawerParam(kind: "create" | "edit" | null, id?: number | null) {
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

  function openCreate(branchId?: number | null) {
    setEditingOfficer(null);
    writeDrawerParam("create");
    setDrawer("create");
    if (branchId) setDrawerDefaultBranchId(branchId);
  }

  const [drawerDefaultBranchId, setDrawerDefaultBranchId] = useState<number | null>(
    filters.branch_id ?? zeroOfficer?.branch_id ?? null,
  );

  function openEdit(officer: LoanOfficerResponse) {
    setEditingOfficer(officer);
    writeDrawerParam("edit", officer.id);
    setDrawer("edit");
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

  const kpiItems = stats
    ? [
        {
          label: "在职信贷员",
          value: `${stats.active_total} 人`,
          hint: `覆盖 ${stats.covered_branch_count} / ${stats.branch_total} 机构`,
        },
        {
          label: "本月新增",
          value: `${stats.month_added} 人`,
          hint: `${new Intl.DateTimeFormat("zh-CN", {
            month: "numeric",
            timeZone: "Asia/Shanghai",
          }).format(new Date())}`,
        },
        {
          label: "离职（历史）",
          value: `${stats.left_total} 人`,
          hint: "不参与配单",
        },
        {
          label: "联系方式",
          value: `${stats.contact_rate}%`,
          hint: "已登记",
        },
      ]
    : [];

  const chipCount = (value: string) =>
    value === "all" ? total : value === "active" ? (stats?.active_total ?? 0) : (stats?.left_total ?? 0);

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        eyebrow="LOAN OFFICERS"
        title="信贷员名册"
        description="信贷员按银行机构建档，报单时选择对接人；离职只停止新配单，历史订单保持原归属。"
        actions={
          canCreate ? (
            <ActionButton onClick={() => openCreate(filters.branch_id ?? zeroOfficer?.branch_id ?? null)}>
              <Plus aria-hidden="true" />
              新建信贷员
            </ActionButton>
          ) : undefined
        }
      />

      {zeroOfficer ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-primary-border bg-primary-soft px-4 py-2.5 text-[11px]">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
          <p className="text-foreground">
            {zeroOfficer.bank_name}
            {zeroOfficer.branch_name}当前 0 名在职信贷员，该机构无法参与报单。
          </p>
          {canCreate ? (
            <button
              type="button"
              onClick={() => openCreate(zeroOfficer.branch_id)}
              className="font-semibold text-primary-text hover:underline"
            >
              为该机构建档 →
            </button>
          ) : null}
        </div>
      ) : null}

      {stats ? (
        <MetricStrip items={kpiItems} />
      ) : (
        <p className="rounded-[8px] border border-border bg-card px-4 py-2 text-[10.5px] text-muted-foreground">
          统计暂时不可用，名册仍可正常查看。
        </p>
      )}

      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
          <h2 className="text-[12px] font-bold">信贷员名册</h2>
          <span className="rounded-full bg-secondary px-1.5 py-px text-[9px] tabular-nums text-muted-foreground">
            {total}
          </span>
          <span className="text-[9.5px] text-text-faint">同一人可分别在多家机构建档</span>
          <span className="ml-auto text-[9px] tabular-nums text-text-faint">
            最近更新 {formatMonthDay(rosterUpdatedAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 px-4 pb-3">
          <SearchInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => {
              setQuery("");
              pushFilters({ q: "" });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submitSearch();
              }
            }}
            placeholder="姓名 / 电话 / 机构"
            label="搜索信贷员"
            maxLength={64}
            className="w-[220px] max-w-full"
          />
          <Select
            aria-label="按机构筛选"
            value={filters.branch_id ?? ""}
            onChange={(event) => {
              const value = Number(event.target.value);
              pushFilters({ branch_id: value || null, bank_id: null });
            }}
            className="min-w-[160px]"
          >
            <option value="">全部机构</option>
            {roster.map((item) => (
              <option key={item.branch_id} value={item.branch_id}>
                {item.bank_name} · {item.branch_name}
              </option>
            ))}
          </Select>

          <div className="flex items-center gap-1" role="group" aria-label="按状态筛选">
            {STATUS_CHIPS.map((chip) => {
              const active = filters.status === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pushFilters({ status: chip.value })}
                  className={[
                    "rounded-[5px] px-2 py-1 text-[10px] font-semibold tabular-nums transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-surface-raised",
                  ].join(" ")}
                >
                  {active ? `${chip.label} ${chipCount(chip.value)}` : `${chip.label} ${chipCount(chip.value)}`}
                </button>
              );
            })}
          </div>

          <span
            className={[
              "ml-auto text-[9.5px] tabular-nums text-text-faint transition-opacity",
              pending ? "opacity-50" : "",
            ].join(" ")}
          >
            {list?.total ?? 0} 人
          </span>
        </div>

        {listFailed || !list ? (
          <ErrorState
            title="信贷员名册加载失败"
            description="统计与机构覆盖不受影响，请稍后重试。"
            onRetry={() => router.refresh()}
          />
        ) : (
          <>
            <div className="border-t border-divider-users">
              <OfficerTable
                items={list.items}
                canEdit={canEdit}
                onEdit={openEdit}
                onClearFilters={clearFilters}
              />
            </div>
            <DataPagination page={list.page} pageSize={list.page_size} total={list.total} />
          </>
        )}
        <div className="border-t border-divider-users px-4 py-2 text-[9px] text-text-faint">
          离职信贷员仅用于历史订单追溯，不参与新配单
        </div>
      </section>

      <CoverageGrid items={roster} />

      <OfficerDrawer
        open={drawer !== null}
        mode={drawer === "edit" && editingOfficer ? "edit" : "create"}
        officer={editingOfficer}
        branches={roster}
        defaultBranchId={drawerDefaultBranchId ?? filters.branch_id}
        onClose={closeDrawer}
        onSaved={handleSaved}
      />
    </div>
  );
}
