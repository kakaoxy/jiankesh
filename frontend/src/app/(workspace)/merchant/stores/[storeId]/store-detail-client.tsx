"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { ConfirmDialog } from "@/components/custom/confirm-dialog";
import { StatusBadge } from "@/components/custom/status-badge";
import { MetricStrip } from "@/components/custom/banks/metric-strip";
import { DataPagination } from "@/components/custom/data-pagination";
import { ErrorState } from "@/components/custom/empty-state";
import { AgentDrawer } from "@/components/custom/merchant/agent-drawer";
import { DeleteAgentDialog, DeleteStoreDialog } from "@/components/custom/merchant/delete-dialogs";
import { AgentTable } from "@/components/custom/merchant/agent-table";
import { StoreDrawer } from "@/components/custom/merchant/store-drawer";
import { formatUpdatedAt, storeCode } from "@/components/custom/merchant/merchant-utils";
import { PageHeader } from "@/components/custom/page-header";
import { useToast } from "@/components/custom/toast";
import type {
  MerchantAgentResponse,
  MerchantOwnerOption,
  MerchantStoreOption,
  MerchantStoreResponse,
  PaginatedMerchantAgents,
} from "@/lib/api/merchant";
import { updateAgent, updateStore } from "@/lib/api/merchant";
import { ApiError } from "@/lib/api-client";

type Props = {
  store: MerchantStoreResponse | null;
  loadFailed: boolean;
  agents: PaginatedMerchantAgents | null;
  agentsFailed: boolean;
  owners: MerchantOwnerOption[];
  stores: MerchantStoreOption[];
  permissions: string[];
  canViewAll: boolean;
  currentUserId: number;
  currentUserName: string;
  page: number;
  initialDrawer: "store" | "agent" | null;
  initialAgent: MerchantAgentResponse | null;
};

export function StoreDetailClient({
  store,
  loadFailed,
  agents,
  agentsFailed,
  owners,
  stores,
  permissions,
  canViewAll,
  currentUserId,
  currentUserName,
  page,
  initialDrawer,
  initialAgent,
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [drawer, setDrawer] = useState<"store" | "agent" | null>(initialDrawer);
  const [editingAgent, setEditingAgent] = useState<MerchantAgentResponse | null>(initialAgent);
  const [agentMode, setAgentMode] = useState<"create" | "edit">(initialAgent ? "edit" : "create");
  const [deletingAgent, setDeletingAgent] = useState<MerchantAgentResponse | null>(null);
  const [deletingStore, setDeletingStore] = useState(false);
  const [busyAgentId, setBusyAgentId] = useState<number | null>(null);
  const [confirmingStore, setConfirmingStore] = useState(false);
  const [confirmingAgent, setConfirmingAgent] = useState<MerchantAgentResponse | null>(null);

  const canUpdateStore = permissions.includes("merchant.store.update");
  const canDeleteStore = permissions.includes("merchant.store.delete");
  const canCreateAgent = permissions.includes("merchant.agent.create");
  const canUpdateAgent = permissions.includes("merchant.agent.update");
  const canDeleteAgent = permissions.includes("merchant.agent.delete");

  function writeDrawerParam(kind: "store" | "agent" | null, id?: number | null) {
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

  function closeDrawer() {
    writeDrawerParam(null);
    setDrawer(null);
    setEditingAgent(null);
  }

  function openStoreEdit() {
    writeDrawerParam("store");
    setDrawer("store");
  }

  function openAgentCreate() {
    setEditingAgent(null);
    setAgentMode("create");
    writeDrawerParam("agent");
    setDrawer("agent");
  }

  function openAgentEdit(agent: MerchantAgentResponse) {
    setEditingAgent(agent);
    setAgentMode("edit");
    writeDrawerParam("agent", agent.id);
    setDrawer("agent");
  }

  function handleSaved(message: string) {
    closeDrawer();
    toast({ title: message });
    startTransition(() => router.refresh());
  }

  function requestToggleStore() {
    if (!store) return;
    if (store.status === "active") {
      setConfirmingStore(true);
      return;
    }
    void applyStoreStatus("active");
  }

  async function applyStoreStatus(nextStatus: "active" | "disabled") {
    if (!store) return;
    try {
      await updateStore(store.id, { status: nextStatus });
      toast({ title: nextStatus === "active" ? "门店已启用" : "门店已停用" });
      startTransition(() => router.refresh());
    } catch (error) {
      toast({
        title: "状态更新失败",
        description: error instanceof ApiError ? error.message : "网络异常，请稍后重试",
        variant: "error",
      });
    }
  }

  function requestToggleAgent(agent: MerchantAgentResponse) {
    if (agent.status === "active") {
      setConfirmingAgent(agent);
      return;
    }
    void applyAgentStatus(agent, "active");
  }

  async function applyAgentStatus(agent: MerchantAgentResponse, nextStatus: "active" | "disabled") {
    setBusyAgentId(agent.id);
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
      setBusyAgentId(null);
    }
  }

  if (loadFailed || !store) {
    return (
      <div className="flex flex-col gap-3.5">
        <BackLink />
        <ErrorState
          title="门店资料加载失败"
          description="门店可能已被删除，或暂时无法连接服务。"
          onRetry={() => router.refresh()}
        />
      </div>
    );
  }

  const kpiItems = [
    { label: "经纪人总数", value: `${store.agent_total} 人`, hint: "含启用与停用" },
    { label: "启用经纪人", value: `${store.agent_active} 人`, hint: "可被新报单选择" },
    { label: "停用经纪人", value: `${store.agent_disabled} 人`, hint: "仅保留历史" },
    { label: "归属销售", value: store.owner_name, hint: store.owner_status === "active" ? "在职" : "已停用" },
  ];

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <BackLink />
        <span className="text-[12px] tabular-nums text-text-faint">{storeCode(store.id)}</span>
      </div>

      <PageHeader
        eyebrow="STORE PROFILE"
        title={store.name}
        description={`${store.owner_name} 名下门店 · 最近更新 ${formatUpdatedAt(store.updated_at)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canUpdateStore ? (
              <ActionButton variant="secondary" onClick={openStoreEdit}>
                编辑门店
              </ActionButton>
            ) : null}
            {canUpdateStore ? (
              <ActionButton variant="secondary" onClick={requestToggleStore}>
                {store.status === "active" ? "停用门店" : "启用门店"}
              </ActionButton>
            ) : null}
          </div>
        }
      />

      <MetricStrip items={kpiItems} />

      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-[12px] border border-border bg-card">
          <div className="flex items-center gap-2 border-b border-divider-users px-4 py-2.5">
            <h2 className="text-[13px] font-bold">门店资料</h2>
            <span className="text-[12px] text-text-faint">报单时展示给客户经理</span>
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-4 py-3 sm:grid-cols-2">
            <InfoRow label="门店名称" value={store.name} />
            <InfoRow label="所属销售" value={store.owner_name} />
            <InfoRow label="所属公司" value={store.company} />
            <InfoRow label="区域" value={store.district} />
            <InfoRow label="商圈" value={store.area} />
            <InfoRow label="状态" value={<StatusBadge status={store.status} />} />
            <InfoRow label="地址" value={store.address} className="sm:col-span-2" />
            <InfoRow label="发票抬头" value={store.invoice_title} className="sm:col-span-2" />
            <InfoRow label="备注" value={store.remark} className="sm:col-span-2" />
          </dl>
        </section>

        <section className="rounded-[12px] border border-border bg-card px-4 py-3">
          <h2 className="text-[13px] font-bold">报单可见性</h2>
          <ul className="mt-2 space-y-2 text-[12px] leading-relaxed text-muted-foreground">
            <li className="flex gap-2">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />
              只有该门店归属销售本人可维护；管理员、跟单、财务可查看全量。
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />
              新报单只能选择启用门店与启用经纪人；停用不追溯历史报单。
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />
              删除门店会级联删除门店下经纪人，历史报单名称快照保留。
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />
              列表手机号默认脱敏，具备编辑权限时可在编辑抽屉查看完整号码。
            </li>
          </ul>
          <p className="mt-3 border-t border-divider-users pt-2 text-[12px] text-text-faint">
            门店编码 {storeCode(store.id)} 仅用于展示，不参与业务唯一性。
          </p>
        </section>
      </div>

      <section className="overflow-hidden rounded-[12px] border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
          <h2 className="text-[13px] font-bold">门店经纪人</h2>
          <span className="rounded-full bg-secondary px-1.5 py-px text-[12px] tabular-nums text-muted-foreground">
            {store.agent_total}
          </span>
          <span className="text-[12px] text-text-faint">经纪人随门店归属销售，停用仅停止新报单选择</span>
          {canCreateAgent ? (
            <span className="ml-auto">
              <ActionButton size="sm" onClick={openAgentCreate}>
                <Plus aria-hidden="true" />
                新增经纪人
              </ActionButton>
            </span>
          ) : null}
        </div>

        {agentsFailed || !agents ? (
          <ErrorState
            title="经纪人加载失败"
            description="门店资料与统计不受影响，请稍后重试。"
            onRetry={() => router.refresh()}
          />
        ) : (
          <>
            <div className="border-t border-divider-users">
              <AgentTable
                items={agents.items}
                canUpdate={canUpdateAgent}
                busyId={busyAgentId}
                compact
                onEdit={openAgentEdit}
                onToggle={requestToggleAgent}
                onClearFilters={() => router.refresh()}
              />
            </div>
            <DataPagination
              page={agents.page}
              pageSize={agents.page_size}
              total={agents.total}
              visibleCount={agents.items.length}
            />
          </>
        )}
        <div className="border-t border-divider-users px-4 py-2 text-[12px] text-text-faint">
          当前页 {agents?.items.length ?? 0} / {agents?.total ?? 0} 名经纪人
          {page > 1 ? ` · 第 ${page} 页` : ""}
        </div>
      </section>

      <StoreDrawer
        open={drawer === "store"}
        mode="edit"
        store={store}
        owners={owners}
        lockOwner={!canViewAll}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        onRequestDelete={canDeleteStore ? () => setDeletingStore(true) : undefined}
        onClose={closeDrawer}
        onSaved={handleSaved}
      />

      <AgentDrawer
        open={drawer === "agent"}
        mode={agentMode}
        agent={editingAgent}
        stores={stores}
        defaultStoreId={store.id}
        lockStore={!canViewAll}
        onRequestDelete={
          canDeleteAgent && editingAgent ? () => setDeletingAgent(editingAgent) : undefined
        }
        onClose={closeDrawer}
        onSaved={handleSaved}
      />

      <ConfirmDialog
        open={confirmingStore}
        onOpenChange={setConfirmingStore}
        title="停用门店"
        description={`停用后「${store.name}」不再出现在新报单的选择中，历史订单与名称快照保留；门店经纪人仍可维护。确认停用？`}
        confirmText="停用"
        destructive
        onConfirm={() => void applyStoreStatus("disabled")}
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
          if (confirmingAgent) void applyAgentStatus(confirmingAgent, "disabled");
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

      {deletingStore ? (
        <DeleteStoreDialog
          store={store}
          onClose={() => setDeletingStore(false)}
          onDeleted={(message) => {
            setDeletingStore(false);
            toast({ title: message });
            startTransition(() => router.push("/merchant/stores"));
          }}
        />
      ) : null}

      {pending ? <span className="sr-only">正在刷新门店数据</span> : null}
    </div>
  );
}

function BackLink() {
  return (
    <Link
      href="/merchant/stores"
      className="inline-flex items-center gap-1 text-[12px] font-semibold text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft aria-hidden="true" className="size-3" />
      返回门店名册
    </Link>
  );
}

function InfoRow({
  label,
  value,
  className,
}: {
  label: string;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <dt className="text-[12px] text-text-faint">{label}</dt>
      <dd className="mt-0.5 text-[13px] leading-relaxed text-foreground">{value || "—"}</dd>
    </div>
  );
}
