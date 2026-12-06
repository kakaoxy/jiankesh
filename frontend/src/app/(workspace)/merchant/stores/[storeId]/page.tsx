import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { StoreDetailClient } from "./store-detail-client";
import { ForbiddenState } from "@/components/custom/forbidden-state";
import type {
  MerchantAgentResponse,
  MerchantOwnerOption,
  MerchantStoreOption,
  MerchantStoreResponse,
  PaginatedMerchantAgents,
} from "@/lib/api/merchant";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";
import { firstParam, parsePositiveId } from "@/lib/route-params";

export const instant = false;

export const metadata: Metadata = {
  title: "门店详情 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;
const PAGE_SIZE = 10;

export default async function StoreDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const session = await getCurrentUser();
  const { storeId: rawStoreId } = await params;
  if (!session) redirect(`/login?returnTo=/merchant/stores/${rawStoreId}`);
  if (!session.user.permissions.includes("merchant.store.view")) return <ForbiddenState />;

  const storeId = parsePositiveId(rawStoreId);
  if (!storeId) notFound();

  const query = await searchParams;
  const page = Math.max(1, Number.parseInt(firstParam(query, "page"), 10) || 1);
  const drawerParam = firstParam(query, "drawer");
  const drawer = drawerParam === "store" || drawerParam === "agent" ? drawerParam : null;
  const drawerId = parsePositiveId(firstParam(query, "id"));

  const [store, agents, owners, options, editingAgent] = await Promise.all([
    serverGet<MerchantStoreResponse>(`/merchant/stores/${storeId}`),
    serverGet<PaginatedMerchantAgents>(
      `/merchant/agents?store_id=${storeId}&page=${page}&page_size=${PAGE_SIZE}`,
    ),
    serverGet<MerchantOwnerOption[]>("/merchant/owners"),
    serverGet<MerchantStoreOption[]>("/merchant/stores/options?status=all"),
    drawer === "agent" && drawerId
      ? serverGet<MerchantAgentResponse>(`/merchant/agents/${drawerId}`)
      : Promise.resolve(null),
  ]);

  if (!store.ok) {
    if (store.status === 404) notFound();
    if (store.status === 403) return <ForbiddenState />;
  }

  // 抽屉 id 必须属于当前门店：销售可能手改 URL，避免跨店编辑到他人经纪人。
  const drawerAgent =
    editingAgent?.ok && editingAgent.data.store_id === storeId ? editingAgent.data : null;

  return (
    <StoreDetailClient
      store={store.ok ? store.data : null}
      loadFailed={!store.ok}
      agents={agents.ok ? agents.data : null}
      agentsFailed={!agents.ok}
      owners={owners.ok ? owners.data : []}
      stores={options.ok ? options.data : []}
      permissions={session.user.permissions}
      canViewAll={session.user.effective_scopes.some((scope) =>
        ["all", "all_orders", "finance"].includes(scope),
      )}
      currentUserId={session.user.id}
      currentUserName={session.user.name}
      page={page}
      initialDrawer={drawer === "agent" && drawerId && !drawerAgent ? null : drawer}
      initialAgent={drawerAgent}
    />
  );
}
