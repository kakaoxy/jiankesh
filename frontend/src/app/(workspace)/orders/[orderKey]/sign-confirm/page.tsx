import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { SignConfirmScreen } from "@/components/custom/orders/sign-confirm-screen";
import type { DispatchBranch } from "@/components/custom/orders/dispatch-screen";
import type { BankRosterResponse } from "@/lib/api/banks";
import type { PaginatedLoanOfficers } from "@/lib/api/loan-officers";
import type { components } from "@/types/api";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";
import { toAgentOption, toStoreOption } from "@/lib/orders/store-options";

type StoreList = components["schemas"]["PaginatedMerchantStores"];
type AgentList = components["schemas"]["PaginatedMerchantAgents"];
type SalesOption = components["schemas"]["OrderOption"];

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ orderKey: string }> }): Promise<Metadata> {
  const { orderKey } = await params;
  return { title: `签单确认 ${orderKey} · 间客权证` };
}

export default async function SignConfirmPage({ params }: { params: Promise<{ orderKey: string }> }) {
  const [session, rosterResult, officersResult, storesResult, agentsResult, salesResult] = await Promise.all([
    getCurrentUser(),
    serverGet<BankRosterResponse>("/banks/roster"),
    serverGet<PaginatedLoanOfficers>("/loan-officers?status=active&page_size=100"),
    serverGet<StoreList>("/merchant/stores?status=active&page_size=100"),
    serverGet<AgentList>("/merchant/agents?status=active&page_size=100"),
    serverGet<SalesOption[]>("/orders/sales-options"),
  ]);
  if (!session?.user.permissions.includes("order.case.update")) return <ForbiddenState />;
  const officers = officersResult.ok
    ? officersResult.data.items.filter((item) => item.status === "active")
    : [];
  const branches: DispatchBranch[] = rosterResult.ok
    ? rosterResult.data.items
        .filter((item) => item.status === "active" && item.bank_status === "active")
        .map((item) => ({
          id: String(item.branch_id),
          bankId: item.bank_id,
          shortName: item.bank_short_name || item.bank_name,
          branch: item.branch_name,
          fullName: item.full_name,
          region: [item.city, item.district].filter(Boolean).join(" · ") || "未填写",
          pubRate: item.pub_rate,
          priRate: item.pri_rate,
          status: item.status,
          bankStatus: item.bank_status,
          officers: officers
            .filter((officer) => officer.branch_id === item.branch_id)
            .map((officer) => ({
              id: String(officer.id),
              name: officer.name,
              phone: officer.phone,
              status: officer.status,
            })),
        }))
    : [];
  const stores = storesResult.ok ? storesResult.data.items.map(toStoreOption) : [];
  const agents = agentsResult.ok ? agentsResult.data.items.map(toAgentOption) : [];
  const salesOptions = salesResult.ok
    ? salesResult.data.map((item) => ({ id: item.id, name: item.name }))
    : [];
  const { orderKey } = await params;
  return (
    <SignConfirmScreen
      orderKey={orderKey}
      branches={branches}
      officersError={!rosterResult.ok || !officersResult.ok}
      stores={stores}
      agents={agents}
      salesOptions={salesOptions}
      identityError={!storesResult.ok || !agentsResult.ok || !salesResult.ok}
    />
  );
}
