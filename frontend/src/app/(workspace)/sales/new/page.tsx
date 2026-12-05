import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { NewOrderScreen } from "@/components/custom/orders/new-order-screen";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";
import type { components } from "@/types/api";

export const instant = false;

export const metadata: Metadata = {
  title: "新建报单 | 间客权证",
};

type StoreList = components["schemas"]["PaginatedMerchantStores"];
type AgentList = components["schemas"]["PaginatedMerchantAgents"];

export default async function NewOrderPage() {
  const [session, storesResult, agentsResult] = await Promise.all([
    getCurrentUser(),
    serverGet<StoreList>("/merchant/stores?status=active&page_size=100"),
    serverGet<AgentList>("/merchant/agents?status=active&page_size=100"),
  ]);
  if (!session?.user.permissions.includes("order.appointment.create")) return <ForbiddenState />;

  const stores = storesResult.ok
    ? storesResult.data.items.map((item) => ({ id: item.id, name: item.name, district: item.district }))
    : [];
  const agents = agentsResult.ok
    ? agentsResult.data.items.map((item) => ({
        id: item.id,
        store_id: item.store_id,
        name: item.name,
        phone: item.phone ?? "",
      }))
    : [];

  return (
    <NewOrderScreen
      salesName={session.user.name}
      stores={stores}
      agents={agents}
      lookupFailed={!storesResult.ok || !agentsResult.ok}
    />
  );
}
