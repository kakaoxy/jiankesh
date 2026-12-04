import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { OfficersClient } from "./officers-client";
import { ForbiddenState } from "@/components/custom/forbidden-state";
import type { BankRosterResponse } from "@/lib/api/banks";
import type {
  LoanOfficerResponse,
  LoanOfficerStats,
  PaginatedLoanOfficers,
} from "@/lib/api/loan-officers";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";

export const instant = false;

export const metadata: Metadata = {
  title: "信贷员名册 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;
const STATUS_VALUES = new Set(["all", "active", "left"]);
const PAGE_SIZE = 20;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parseId(raw: string): number | null {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export default async function OfficersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/officers");
  if (!session.user.permissions.includes("bank.loan_officer.view")) return <ForbiddenState />;

  const params = await searchParams;
  const q = first(params, "q").trim();
  const bankId = parseId(first(params, "bank_id"));
  const branchId = parseId(first(params, "branch_id"));
  const statusRaw = first(params, "status");
  const status = STATUS_VALUES.has(statusRaw) ? statusRaw : "all";
  const page = Math.max(1, Number.parseInt(first(params, "page"), 10) || 1);
  const drawerParam = first(params, "drawer");
  // §7.4 地址：?drawer=create / ?drawer=edit&id=；兼容旧链接 officer/officer-edit。
  const drawer =
    drawerParam === "create" || drawerParam === "officer"
      ? "create"
      : drawerParam === "edit" || drawerParam === "officer-edit"
        ? "edit"
        : null;
  const drawerId = parseId(first(params, "id"));

  const query = new URLSearchParams({
    page: String(page),
    page_size: String(PAGE_SIZE),
    status,
  });
  if (q) query.set("q", q);
  if (bankId) query.set("bank_id", String(bankId));
  if (branchId) query.set("branch_id", String(branchId));

  // KPI 与列表使用同一组筛选（状态除外），避免同屏出现两个“总数”。
  const statsQuery = new URLSearchParams();
  if (q) statsQuery.set("q", q);
  if (bankId) statsQuery.set("bank_id", String(bankId));
  if (branchId) statsQuery.set("branch_id", String(branchId));
  const statsUrl = `/loan-officers/stats${statsQuery.size ? `?${statsQuery.toString()}` : ""}`;

  // KPI、名册、机构选项与抽屉预填互不依赖，一次并行拉取（FE-01）。
  const [stats, list, roster, editOfficer] = await Promise.all([
    serverGet<LoanOfficerStats>(statsUrl),
    serverGet<PaginatedLoanOfficers>(`/loan-officers?${query.toString()}`),
    serverGet<BankRosterResponse>("/banks/roster"),
    drawer === "edit" && drawerId
      ? serverGet<LoanOfficerResponse>(`/loan-officers/${drawerId}`)
      : Promise.resolve(null),
  ]);

  return (
    <OfficersClient
      // q 变化时重挂载，保证搜索框跟随 URL（前进/后退、直接改地址）。
      key={`officers-${q}`}
      stats={stats.ok ? stats.data : null}
      list={list.ok ? list.data : null}
      listFailed={!list.ok}
      roster={roster.ok ? roster.data.items : []}
      rosterUpdatedAt={roster.ok ? roster.data.summary.updated_at : null}
      permissions={session.user.permissions}
      filters={{ q, bank_id: bankId, branch_id: branchId, status, page }}
      initialDrawer={drawer}
      initialOfficer={editOfficer?.ok ? editOfficer.data : null}
    />
  );
}
