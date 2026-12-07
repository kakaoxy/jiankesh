"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { MetricStrip } from "@/components/custom/banks/metric-strip";
import { DataPagination } from "@/components/custom/data-pagination";
import { ErrorState } from "@/components/custom/empty-state";
import { SearchInput, Select } from "@/components/custom/form-controls";
import { AgentDrawer } from "@/components/custom/merchant/agent-drawer";
import { AgentTable } from "@/components/custom/merchant/agent-table";
import { DeleteAgentDialog } from "@/components/custom/merchant/delete-dialogs";
import { PageHeader } from "@/components/custom/page-header";
import { useToast } from "@/components/custom/toast";
import type {
  MerchantAgentResponse,
  MerchantAgentStats,
  MerchantOwnerOption,
  MerchantStoreOption,
  PaginatedMerchantAgents,
} from "@/lib/api/merchant";
import { agentExportUrl, fetchAgent, updateAgent } from "@/lib/api/merchant";
import { ApiError } from "@/lib/api-client";

type Filters = {
  keyword: string;
  store_id: number | null;
  owner_id: number | null;
  status: "all" | "active" | "disabled";
  page: number;
};

type Props = {
  stats: MerchantAgentStats | null;
  list: PaginatedMerchantAgents | null;
  listFailed: boolean;
  stores: MerchantStoreOption[];
  owners: MerchantOwnerOption[];
  permissions: string[];
  canViewAll: boolean;
  filters: Filters;
  initialDrawer: "create" | "edit" | null;
  initialAgent: MerchantAgentResponse | null;
  defaultStoreId: number | null;
};

export function AgentsClient({
  stats,
  list,
  listFailed,
  stores,
  owners,
  permissions,
  canViewAll,
  filters,
  initialDrawer,
  initialAgent,
  defaultStoreId,
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(filters.keyword);
  const [drawer, setDrawer] = useState<"create" | "edit" | null>(initialDrawer);
  const [editingAgent, setEditingAgent] = useState<MerchantAgentResponse | null>(initialAgent);
  const [deletingAgent, setDeletingAgent] = useState<MerchantAgentResponse | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmingAgent, setConfirmingAgent] = useState<MerchantAgentResponse | null>(null);

  const canCreate = permissions.includes("merchant.agent.create");
  const canUpdate = permissions.includes("merchant.agent.update");
  const canDelete = permissions.includes("merchant.agent.delete");
  const canExport = permissions.includes("merchant.agent.export");
  const total = stats?.agent_total ?? list?.total ?? 0;

  function pushFilters(next: Partial<Filters>) {
    const merged = { ...filters, ...next, page: 1 };
    const params = new URLSearchParams();
    if (merged.keyword) params.set("keyword", merged.keyword);
    if (merged.store_id) params.set("store_id", String(merged.store_id));
    if (merged.owner_id) params.set("owner_id", String(merged.owner_id));
    if (merged.status !== "all") params.set("status", merged.status);
    const search = params.toString();
    startTransition(() =>
      router.push(`/merchant/agents${search ? `?${search}` : ""}`, { scroll: false }),
    );
  }

  function clearFilters() {
    setQuery("");
    startTransition(() => router.push("/merchant/agents", { scroll: false }));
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
    setEditingAgent(null);
    writeDrawerParam("create");
    setDrawer("create");
  }

  async function openEdit(agent: MerchantAgentResponse) {
    // 列表手机号是脱敏值，编辑前取详情，避免把 138****4021 原样提交。
    let detail = agent;
    try {
      detail = await fetchAgent(agent.id);
    } catch {
      // 详情失败时退回列表数据，保存会由后端校验兜底。
    }
    setEditingAgent(detail);
    writeDrawerParam("edit", agent.id);
    setDrawer("edit");
  }

  function closeDrawer() {
    writeDrawerParam(null);
    setDrawer(null);
    setEditingAgent(null);
  }

  function handleSaved(message: string) {
    closeDrawer();
    toast({ title: message });
    startTransition(() => router.refresh());
  }

  function requestToggleStatus(agent: MerchantAgentResponse) {
    if (agent.status === "active") {
      setConfirmingAgent(agent);
      return;
    }
    void applyStatus(agent, "active");
  }

  async function applyStatus(agent: MerchantAgentResponse, nextStatus: "active" | "disabled") {
    setBusyId(agent.id);
    try {
      await updateAgent(agent.id, { status: nextStatus });
      toast({ title: nextStatus === "active" ? `「${agent.name}」已启用` : `「${agent.name}」已停用` });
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
          label: "经纪人总数",
          value: `${stats.agent_total} 人`,
          hint: `覆盖 ${stats.covered_store_count} / ${stats.store_total} 家门店`,
        },
        { label: "启用经纪人", value: `${stats.agent_active} 人`, hint: "可被新报单选择" },
        { label: "停用（历史）", value: `${stats.agent_disabled} 人`, hint: "仅保留名称快照" },
        { label: "无启用经纪人门店", value: `${stats.missing_agent_store_count} 家`, hint: "需补人" },
      ]
    : [];

  const chipCount = (value: Filters["status"]) =>
    value === "all"
      ? (stats?.agent_total ?? total)
      : value === "active"
        ? (stats?.agent_active ?? 0)
        : (stats?.agent_disabled ?? 0);

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        eyebrow="MERCHANT AGENTS"
        title="经纪人名册"
        description="经纪人随门店归属销售；停用只禁止新报单选择，历史报单中的姓名与手机号快照保留。"
        actions={
          canCreate ? (
            <ActionButton onClick={openCreate}>
              <Plus aria-hidden="true" />
              新增经纪人
            </ActionButton>
          ) : undefined
        }
      />

      {stats ? (
        <MetricStrip items={kpiItems} />
      ) : (
        <p className="rounded-[8px] border border-border bg-card px-4 py-2 text-[10.5px] text-muted-foreground">
          统计暂时不可用，经纪人名册仍可正常查看。
        </p>
      )}

      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
          <h2 className="text-[12px] font-bold">经纪人名册</h2>
          <span className="rounded-full bg-secondary px-1.5 py-px text-[9px] tabular-nums text-muted-foreground">
            {total}
          </span>
          <span className="text-[9.5px] text-text-faint">同一门店可维护多名经纪人</span>
          <span className="ml-auto text-[9px] tabular-nums text-text-faint">
            {stats ? `启用 ${stats.agent_active} · 停用 ${stats.agent_disabled}` : ""}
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
            placeholder="姓名 / 手机号"
            label="搜索经纪人"
            className="w-[180px] max-w-full"
          />
          <Select
            aria-label="按门店筛选"
            value={filters.store_id ?? ""}
            onChange={(event) => pushFilters({ store_id: Number(event.target.value) || null })}
            className="min-w-[170px]"
          >
            <option value="">全部门店</option>
            {stores.map((store) => (
              <option key={store.id} value={store.id}>
                {store.name}
                {store.status === "disabled" ? "（停用）" : ""}
              </option>
            ))}
          </Select>
          <Select
            aria-label="按销售筛选"
            value={filters.owner_id ?? ""}
            onChange={(event) => pushFilters({ owner_id: Number(event.target.value) || null })}
            className="min-w-[120px]"
          >
            <option value="">全部销售</option>
            {owners.map((owner) => (
              <option key={owner.id} value={owner.id}>
                {owner.name}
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

          <span
            className={[
              "ml-auto flex items-center gap-3 text-[9.5px] tabular-nums text-text-faint transition-opacity",
              pending ? "opacity-50" : "",
            ].join(" ")}
          >
            {canExport ? (
              <a
                href={agentExportUrl({
                  keyword: filters.keyword || undefined,
                  store_id: filters.store_id ?? undefined,
                  owner_id: filters.owner_id ?? undefined,
                  status: filters.status,
                })}
                className="rounded-[5px] border border-border px-2 py-1 font-semibold text-muted-foreground hover:bg-surface-raised hover:text-foreground"
              >
                导出 CSV
              </a>
            ) : null}
            {list?.total ?? 0} 人
          </span>
        </div>

        {listFailed || !list ? (
          <ErrorState
            title="经纪人名册加载失败"
            description="统计不受影响，请稍后重试。"
            onRetry={() => router.refresh()}
          />
        ) : (
          <>
            <div className="border-t border-divider-users">
              <AgentTable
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
          列表手机号默认脱敏；具备编辑权限可在编辑抽屉查看完整号码
        </div>
      </section>

      <AgentDrawer
        open={drawer !== null}
        mode={drawer === "edit" && editingAgent ? "edit" : "create"}
        agent={editingAgent}
        stores={stores}
        defaultStoreId={defaultStoreId}
        lockStore={!canViewAll}
        onRequestDelete={
          canDelete && editingAgent ? () => setDeletingAgent(editingAgent) : undefined
        }
        onClose={closeDrawer}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={confirmingAgent !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmingAgent(null);
        }}
        title="停用经纪人"
        description={`停用后「${confirmingAgent?.name ?? ""}」不再出现在新报单可选的经纪人中，历史记录与名称快照保留。确认停用？`}
        confirmText="停用"
        destructive
        onConfirm={() => {
          if (confirmingAgent) void applyStatus(confirmingAgent, "disabled");
        }}
      />

      {deletingAgent ? (
        <DeleteAgentDialog
          agent={deletingAgent}
          onClose={() => setDeletingAgent(null)}
          onDeleted={(message) => {
            setDeletingAgent(null);
            closeDrawer();
            toast({ title: message });
            startTransition(() => router.refresh());
          }}
        />
      ) : null}
    </div>
  );
}
