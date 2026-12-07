import type { Metadata } from "next";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { DispatchScreen, type DispatchBranch, type DispatchUnassignedBank } from "@/components/custom/orders/dispatch-screen";
import type { BankRosterResponse } from "@/lib/api/banks";
import type { PaginatedLoanOfficers } from "@/lib/api/loan-officers";
import type { PaginatedUsers } from "@/lib/api/users";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ appointmentId: string }> }): Promise<Metadata> {
  const { appointmentId } = await params;
  return { title: `派单 ${appointmentId} · 间客权证` };
}

export default async function DispatchDetailPage({ params }: { params: Promise<{ appointmentId: string }> }) {
  const { appointmentId } = await params;
  const [rosterResult, officersResult, usersResult, session] = await Promise.all([
    serverGet<BankRosterResponse>("/banks/roster"),
    serverGet<PaginatedLoanOfficers>("/loan-officers?status=active&page_size=100"),
    serverGet<PaginatedUsers>("/users?status=active&page_size=100"),
    getCurrentUser(),
  ]);

  if (!session?.user.permissions.includes("order.dispatch.update")) return <ForbiddenState />;

  const officers = officersResult.ok ? officersResult.data.items.filter((item) => item.status === "active") : [];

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

  const owners = usersResult.ok
    ? usersResult.data.items
        .filter((item) => item.status === "active")
        .map((item) => ({ id: item.id, name: item.name }))
    : [];
  if (session && !owners.some((item) => item.id === session.user.id)) {
    owners.unshift({ id: session.user.id, name: session.user.name });
  }

  const unassignedBanks: DispatchUnassignedBank[] = rosterResult.ok
    ? rosterResult.data.unassigned_banks
        .filter((item) => item.status === "active")
        .map((item) => ({ id: item.id, name: item.name, shortName: item.short_name }))
    : [];

  return (
    <DispatchScreen
      appointmentId={appointmentId}
      branches={branches}
      unassignedBanks={unassignedBanks}
      officersError={!officersResult.ok}
      currentUserName={session?.user.name ?? ""}
      owners={owners}
      receivers={owners}
      canUpload={session?.user.permissions.includes("order.case.update") ?? false}
    />
  );
}
