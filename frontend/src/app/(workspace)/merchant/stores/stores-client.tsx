"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { formatMonthDay } from "@/components/custom/banks/bank-utils";
import { MetricStrip } from "@/components/custom/banks/metric-strip";
import { DataPagination } from "@/components/custom/data-pagination";
import { ErrorState } from "@/components/custom/empty-state";
import { SearchInput, Select } from "@/components/custom/form-controls";
import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { DeleteStoreDialog } from "@/components/custom/merchant/delete-dialogs";
import { StoreTable } from "@/components/custom/merchant/store-table";
import { StoreDrawer } from "@/components/custom/merchant/store-drawer";
import { PageHeader } from "@/components/custom/page-header";
import { useToast } from "@/components/custom/toast";
import type {
  MerchantOwnerOption,
  MerchantStoreResponse,
  MerchantStoreStats,
  PaginatedMerchantStores,
} from "@/lib/api/merchant";
import { storeExportUrl, updateStore } from "@/lib/api/merchant";
import { ApiError } from "@/lib/api-client";

type Filters = {
  keyword: string;
  owner_id: number | null;
  district: string;
  status: "all" | "active" | "disabled";
  missing_agents: boolean;
  page: number;
};

type Props = {
  stats: MerchantStoreStats | null;
  list: PaginatedMerchantStores | null;
  listFailed: boolean;
  owners: MerchantOwnerOption[];
  permissions: string[];
  canViewAll: boolean;
  currentUserId: number;
  currentUserName: string;
  filters: Filters;
  initialDrawer: "create" | "edit" | null;
  initialStore: MerchantStoreResponse | null;
};

export function StoresClient({
  stats,
  list,
  listFailed,
  owners,
  permissions,
  canViewAll,
  currentUserId,
  currentUserName,
  filters,
  initialDrawer,
  initialStore,
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(filters.keyword);
  const [drawer, setDrawer] = useState<"create" | "edit" | null>(initialDrawer);
  const [editingStore, setEditingStore] = useState<MerchantStoreResponse | null>(initialStore);
  const [deletingStore, setDeletingStore] = useState<MerchantStoreResponse | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmingStore, setConfirmingStore] = useState<MerchantStoreResponse | null>(null);

  const canCreate = permissions.includes("merchant.store.create");
  const canUpdate = permissions.includes("merchant.store.update");
  const canDelete = permissions.includes("merchant.store.delete");
  const canExport = permissions.includes("merchant.store.export");
  const total = stats?.store_total ?? list?.total ?? 0;

  function pushFilters(next: Partial<Filters>) {
    const merged = { ...filters, ...next, page: 1 };
    const params = new URLSearchParams();
    if (merged.keyword) params.set("keyword", merged.keyword);
    if (merged.owner_id) params.set("owner_id", String(merged.owner_id));
    if (merged.district) params.set("district", merged.district);
    if (merged.status !== "all") params.set("status", merged.status);
    if (merged.missing_agents) params.set("missing_agents", "1");
    const search = params.toString();
    startTransition(() =>
      router.push(`/merchant/stores${search ? `?${search}` : ""}`, { scroll: false }),
    );
  }

  function clearFilters() {
    setQuery("");
    startTransition(() => router.push("/merchant/stores", { scroll: false }));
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

  function openCreate() {
    setEditingStore(null);
    writeDrawerParam("create");
    setDrawer("create");
  }

  function openEdit(store: MerchantStoreResponse) {
    setEditingStore(store);
    writeDrawerParam("edit", store.id);
    setDrawer("edit");
  }

  function closeDrawer() {
    writeDrawerParam(null);
    setDrawer(null);
    setEditingStore(null);
  }

  function handleSaved(message: string) {
    closeDrawer();
    toast({ title: message });
    startTransition(() => router.refresh());
  }

  function requestToggleStatus(store: MerchantStoreResponse) {
    if (store.status === "active") {
      setConfirmingStore(store);
      return;
    }
    void applyStatus(store, "active");
  }

  async function applyStatus(store: MerchantStoreResponse, nextStatus: "active" | "disabled") {
    setBusyId(store.id);
    try {
      await updateStore(store.id, { status: nextStatus });
      toast({ title: nextStatus === "active" ? `门店「${store.name}」已启用` : `门店「${store.name}」已停用` });
      startTransition(() => router.refresh());
    } catch (error) {
      toast({
        title: "状态更新失败",
        description: error instanceof ApiError ? error.message : "网络异常，请稍后重试",
        variant: "error",
      });
    } finally {
      setBusyId(null);
    }
  }

  const kpiItems = stats
    ? [
        {
          label: "门店总数",
          value: `${stats.store_total} 家`,
          hint: `启用 ${stats.store_active} · 停用 ${stats.store_disabled}`,
        },
        {
          label: "门店经纪人",
          value: `${stats.agent_total} 人`,
          hint: `启用 ${stats.agent_active} · 停用 ${stats.agent_disabled}`,
        },
        {
          label: "归属销售",
          value: `${stats.owner_count} 人`,
          hint: "销售各自主维护门店",
        },
        {
          label: "待补经纪人",
          value: `${stats.missing_agent_store_count} 家`,
          hint: "无启用经纪人",
        },
      ]
    : [];

  const chipCount = (value: Filters["status"]) =>
    value === "all"
      ? (stats?.store_total ?? total)
      : value === "active"
        ? (stats?.store_active ?? 0)
        : (stats?.store_disabled ?? 0);

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        eyebrow="MERCHANT STORES"
        title="门店名册"
        description="门店由销售自维护，报单时选择本人启用门店与启用经纪人；停用只影响新报单，不追溯历史。"
        actions={
          canCreate ? (
            <ActionButton onClick={openCreate}>
              <Plus aria-hidden="true" />
              新增门店
            </ActionButton>
          ) : undefined
        }
      />

      {stats && stats.missing_stores.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-primary-border bg-primary-soft px-4 py-2.5 text-[11px]">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
          <p className="text-foreground">
            {stats.missing_stores.map((item) => item.name).join("、")} 暂无启用经纪人，报单时无法选择。
          </p>
          <button
            type="button"
            onClick={() => pushFilters({ missing_agents: true, status: "all" })}
            className="font-semibold text-primary-text hover:underline"
          >
            查看待补门店 →
          </button>
        </div>
      ) : null}

      {stats ? (
        <MetricStrip items={kpiItems} />
      ) : (
        <p className="rounded-[8px] border border-border bg-card px-4 py-2 text-[10.5px] text-muted-foreground">
          统计暂时不可用，门店名册仍可正常查看。
        </p>
      )}

      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
          <h2 className="text-[12px] font-bold">门店名册</h2>
          <span className="rounded-full bg-secondary px-1.5 py-px text-[9px] tabular-nums text-muted-foreground">
            {total}
          </span>
          <span className="text-[9.5px] text-text-faint">门店名称全局不唯一，按销售独立维护</span>
          <span className="ml-auto text-[9px] tabular-nums text-text-faint">
            最近更新 {formatMonthDay(stats?.updated_at)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 px-4 pb-3">
          <SearchInput
            value={query}
            maxLength={64}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => {
              setQuery("");
              pushFilters({ keyword: "" });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                pushFilters({ keyword: query.trim() });
              }
            }}
            placeholder="门店 / 公司 / 地址"
            label="搜索门店"
            className="w-[200px] max-w-full"
          />
          <Select
            aria-label="按销售筛选"
            value={filters.owner_id ?? ""}
            onChange={(event) => pushFilters({ owner_id: Number(event.target.value) || null })}
            className="min-w-[130px]"
          >
            <option value="">全部销售</option>
            {owners.map((owner) => (
              <option key={owner.id} value={owner.id}>
                {owner.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="按区域筛选"
            value={filters.district}
            onChange={(event) => pushFilters({ district: event.target.value })}
            className="min-w-[150px]"
          >
            <option value="">全部区域</option>
            {(stats?.districts ?? []).map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>

          <div className="flex items-center gap-1" role="group" aria-label="按状态筛选">
            {(["all", "active", "disabled"] as const).map((value) => {
              const active = filters.status === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pushFilters({ status: value })}
                  className={[
                    "rounded-[5px] px-2 py-1 text-[10px] font-semibold tabular-nums transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-surface-raised",
                  ].join(" ")}
                >
                  {value === "all" ? "全部" : value === "active" ? "启用" : "停用"} {chipCount(value)}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-pressed={filters.missing_agents}
            onClick={() => pushFilters({ missing_agents: !filters.missing_agents })}
            className={[
              "rounded-[5px] border px-2 py-1 text-[10px] font-semibold transition-colors",
              filters.missing_agents
                ? "border-primary-border bg-primary-soft text-primary-text"
                : "border-border text-muted-foreground hover:bg-surface-raised",
            ].join(" ")}
          >
            待补经纪人 {stats?.missing_agent_store_count ?? 0}
          </button>

          <span
            className={[
              "ml-auto flex items-center gap-3 text-[9.5px] tabular-nums text-text-faint transition-opacity",
              pending ? "opacity-50" : "",
            ].join(" ")}
          >
            {canExport ? (
              <a
                href={storeExportUrl({
                  keyword: filters.keyword || undefined,
                  owner_id: filters.owner_id ?? undefined,
                  district: filters.district || undefined,
                  status: filters.status,
                  missing_agents: filters.missing_agents || undefined,
                })}
                className="rounded-[5px] border border-border px-2 py-1 font-semibold text-muted-foreground hover:bg-surface-raised hover:text-foreground"
              >
                导出 CSV
              </a>
            ) : null}
            {list?.total ?? 0} 家
          </span>
        </div>

        {listFailed || !list ? (
          <ErrorState
            title="门店名册加载失败"
            description="统计不受影响，请稍后重试。"
            onRetry={() => router.refresh()}
          />
        ) : (
          <>
            <div className="border-t border-divider-users">
              <StoreTable
                items={list.items}
                canUpdate={canUpdate}
                busyId={busyId}
                onEdit={openEdit}
                onToggle={requestToggleStatus}
                onClearFilters={clearFilters}
              />
            </div>
            <DataPagination page={list.page} pageSize={list.page_size} total={list.total} />
          </>
        )}
        <div className="border-t border-divider-users px-4 py-2 text-[9px] text-text-faint">
          删除门店会级联删除该门店经纪人；历史报单中的名称快照保留
        </div>
      </section>

      <StoreDrawer
        open={drawer !== null}
        mode={drawer === "edit" && editingStore ? "edit" : "create"}
        store={editingStore}
        owners={owners}
        lockOwner={!canViewAll}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        defaultOwnerId={filters.owner_id}
        onRequestDelete={
          canDelete && editingStore ? () => setDeletingStore(editingStore) : undefined
        }
        onClose={closeDrawer}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={confirmingStore !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmingStore(null);
        }}
        title="停用门店"
        description={`停用后「${confirmingStore?.name ?? ""}」不再出现在新报单的选择中，历史订单与名称快照保留；门店经纪人仍可维护。确认停用？`}
        confirmText="停用"
        destructive
        onConfirm={() => {
          if (confirmingStore) void applyStatus(confirmingStore, "disabled");
        }}
      />

      {deletingStore ? (
        <DeleteStoreDialog
          store={deletingStore}
          onClose={() => setDeletingStore(null)}
          onDeleted={(message) => {
            setDeletingStore(null);
            closeDrawer();
            toast({ title: message });
            startTransition(() => router.refresh());
          }}
        />
      ) : null}
    </div>
  );
}
