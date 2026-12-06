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
type SalesOption = components["schemas"]["OrderOption"];
type BankOption = components["schemas"]["BankOption"];
type OwnerOption = components["schemas"]["MerchantOwnerOption"];

export default async function NewOrderPage() {
  const [session, storesResult, agentsResult, salesResult, banksResult, ownersResult] = await Promise.all([
    getCurrentUser(),
    serverGet<StoreList>("/merchant/stores?status=active&page_size=100"),
    serverGet<AgentList>("/merchant/agents?status=active&page_size=100"),
    serverGet<SalesOption[]>("/orders/sales-options"),
    serverGet<BankOption[]>("/banks/options"),
    serverGet<OwnerOption[]>("/merchant/owners"),
  ]);
  if (!session?.user.permissions.includes("order.appointment.create")) return <ForbiddenState />;

  const stores = storesResult.ok
    ? storesResult.data.items.map((item) => ({
        id: item.id,
        name: item.name,
        district: item.district,
        address: item.address,
        owner_id: item.owner_id,
        owner_name: item.owner_name,
        status: item.status,
        agent_total: item.agent_total,
        agent_active: item.agent_active,
      }))
    : [];
  const agents = agentsResult.ok
    ? agentsResult.data.items.map((item) => ({
        id: item.id,
        store_id: item.store_id,
        name: item.name,
        phone: item.phone ?? "",
      }))
    : [];
  const salesPeople = salesResult.ok
    ? salesResult.data
    : [{ id: session.user.id, name: session.user.name }];
  const isSales = session.user.roles.some((role) => role.code === "sales");
  const owners = ownersResult.ok ? ownersResult.data : [];
  const canCreateStore =
    session.user.permissions.includes("merchant.store.create") &&
    (isSales || owners.length > 0);
  const canCreateAgent =
    session.user.permissions.includes("merchant.agent.create");

  return (
    <NewOrderScreen
      salesId={session.user.id}
      salesName={session.user.name}
      salesPeople={salesPeople}
      salesOptionsFailed={!salesResult.ok}
      stores={stores}
      agents={agents}
      banks={banksResult.ok ? banksResult.data : []}
      bankOptionsFailed={!banksResult.ok}
      lookupFailed={!storesResult.ok || !agentsResult.ok}
      canCreateStore={canCreateStore}
      canCreateAgent={canCreateAgent}
      storeOwners={owners}
      lockStoreOwner={isSales}
    />
  );
}
