import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AgentsClient } from "./agents-client";
import { ForbiddenState } from "@/components/custom/forbidden-state";
import type {
  MerchantAgentResponse,
  MerchantAgentStats,
  MerchantOwnerOption,
  MerchantStoreOption,
  PaginatedMerchantAgents,
} from "@/lib/api/merchant";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";

export const instant = false;

export const metadata: Metadata = {
  title: "经纪人名册 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;
const STATUS_VALUES = new Set(["all", "active", "disabled"]);
const PAGE_SIZE = 10;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parseId(raw: string): number | null {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export default async function AgentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/merchant/agents");
  if (!session.user.permissions.includes("merchant.agent.view")) return <ForbiddenState />;

  const params = await searchParams;
  const keyword = first(params, "keyword").trim();
  const storeId = parseId(first(params, "store_id"));
  const ownerId = parseId(first(params, "owner_id"));
  const statusRaw = first(params, "status");
  const status = (STATUS_VALUES.has(statusRaw) ? statusRaw : "all") as
    | "all"
    | "active"
    | "disabled";
  const page = Math.max(1, Number.parseInt(first(params, "page"), 10) || 1);
  const drawerParam = first(params, "drawer");
  const drawer = drawerParam === "create" || drawerParam === "edit" ? drawerParam : null;
  const drawerId = parseId(first(params, "id"));

  const query = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE), status });
  if (keyword) query.set("keyword", keyword);
  if (storeId) query.set("store_id", String(storeId));
  if (ownerId) query.set("owner_id", String(ownerId));

  const [stats, list, stores, owners, drawerAgent] = await Promise.all([
    serverGet<MerchantAgentStats>("/merchant/agents/stats"),
    serverGet<PaginatedMerchantAgents>(`/merchant/agents?${query.toString()}`),
    serverGet<MerchantStoreOption[]>("/merchant/stores/options?status=all"),
    serverGet<MerchantOwnerOption[]>("/merchant/owners"),
    drawer === "edit" && drawerId
      ? serverGet<MerchantAgentResponse>(`/merchant/agents/${drawerId}`)
      : Promise.resolve(null),
  ]);

  return (
    <AgentsClient
      stats={stats.ok ? stats.data : null}
      list={list.ok ? list.data : null}
      listFailed={!list.ok}
      stores={stores.ok ? stores.data : []}
      owners={owners.ok ? owners.data : []}
      permissions={session.user.permissions}
      canViewAll={session.user.effective_scopes.some((scope) =>
        ["all", "all_orders", "finance"].includes(scope),
      )}
      filters={{ keyword, store_id: storeId, owner_id: ownerId, status, page }}
      initialDrawer={drawer === "edit" && !drawerAgent?.ok ? null : drawer}
      initialAgent={drawerAgent?.ok ? drawerAgent.data : null}
      defaultStoreId={storeId}
    />
  );
}
