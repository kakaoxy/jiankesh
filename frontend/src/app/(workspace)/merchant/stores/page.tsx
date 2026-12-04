import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { StoresClient } from "./stores-client";
import { ForbiddenState } from "@/components/custom/forbidden-state";
import type {
  MerchantOwnerOption,
  MerchantStoreResponse,
  MerchantStoreStats,
  PaginatedMerchantStores,
} from "@/lib/api/merchant";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";

export const instant = false;

export const metadata: Metadata = {
  title: "门店名册 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;
const STATUS_VALUES = new Set(["all", "active", "disabled"]);
const PAGE_SIZE = 8;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parseId(raw: string): number | null {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export default async function StoresPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/merchant/stores");
  if (!session.user.permissions.includes("merchant.store.view")) return <ForbiddenState />;

  const params = await searchParams;
  const keyword = first(params, "keyword").trim();
  const ownerId = parseId(first(params, "owner_id"));
  const district = first(params, "district").trim();
  const statusRaw = first(params, "status");
  const status = (STATUS_VALUES.has(statusRaw) ? statusRaw : "all") as
    | "all"
    | "active"
    | "disabled";
  const missingAgents = first(params, "missing_agents") === "1";
  const page = Math.max(1, Number.parseInt(first(params, "page"), 10) || 1);
  const drawerParam = first(params, "drawer");
  const drawer = drawerParam === "create" || drawerParam === "edit" ? drawerParam : null;
  const drawerId = parseId(first(params, "id"));

  const query = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE), status });
  if (keyword) query.set("keyword", keyword);
  if (ownerId) query.set("owner_id", String(ownerId));
  if (district) query.set("district", district);
  if (missingAgents) query.set("missing_agents", "true");

  const [stats, list, owners, drawerStore] = await Promise.all([
    serverGet<MerchantStoreStats>("/merchant/stores/stats"),
    serverGet<PaginatedMerchantStores>(`/merchant/stores?${query.toString()}`),
    serverGet<MerchantOwnerOption[]>("/merchant/owners"),
    drawer === "edit" && drawerId
      ? serverGet<MerchantStoreResponse>(`/merchant/stores/${drawerId}`)
      : Promise.resolve(null),
  ]);

  return (
    <StoresClient
      stats={stats.ok ? stats.data : null}
      list={list.ok ? list.data : null}
      listFailed={!list.ok}
      owners={owners.ok ? owners.data : []}
      permissions={session.user.permissions}
      canViewAll={session.user.effective_scopes.some((scope) =>
        ["all", "all_orders", "finance"].includes(scope),
      )}
      currentUserId={session.user.id}
      currentUserName={session.user.name}
      filters={{ keyword, owner_id: ownerId, district, status, missing_agents: missingAgents, page }}
      initialDrawer={drawer === "edit" && !drawerStore?.ok ? null : drawer}
      initialStore={drawerStore?.ok ? drawerStore.data : null}
    />
  );
}
