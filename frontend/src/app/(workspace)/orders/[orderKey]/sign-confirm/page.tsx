import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { SignConfirmScreen } from "@/components/custom/orders/sign-confirm-screen";
import type { DispatchBranch } from "@/components/custom/orders/dispatch-screen";
import type { BankRosterResponse } from "@/lib/api/banks";
import type { PaginatedLoanOfficers } from "@/lib/api/loan-officers";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ orderKey: string }> }): Promise<Metadata> {
  const { orderKey } = await params;
  return { title: `签单确认 ${orderKey} · 间客权证` };
}

export default async function SignConfirmPage({ params }: { params: Promise<{ orderKey: string }> }) {
  const [session, rosterResult, officersResult] = await Promise.all([
    getCurrentUser(),
    serverGet<BankRosterResponse>("/banks/roster"),
    serverGet<PaginatedLoanOfficers>("/loan-officers?status=active&page_size=100"),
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
  const { orderKey } = await params;
  return (
    <SignConfirmScreen
      orderKey={orderKey}
      branches={branches}
      officersError={!rosterResult.ok || !officersResult.ok}
    />
  );
}
