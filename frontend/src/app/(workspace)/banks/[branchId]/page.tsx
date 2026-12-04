import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { BranchDetailClient, type BranchDrawerKind } from "./branch-detail-client";
import { ForbiddenState } from "@/components/custom/forbidden-state";
import type {
  BankRosterResponse,
  BranchDetailResponse,
  BankPolicyListResponse,
} from "@/lib/api/banks";
import type { LoanOfficerResponse, PaginatedLoanOfficers } from "@/lib/api/loan-officers";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";

export const instant = false;

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parseId(raw: string): number | null {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const DRAWERS = new Set<BranchDrawerKind>(["branch", "policy", "officer"]);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ branchId: string }>;
}): Promise<Metadata> {
  const { branchId } = await params;
  return { title: `合作银行机构 ${branchId} · 间客权证` };
}

export default async function BranchDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ branchId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const session = await getCurrentUser();
  if (!session) redirect(`/login?returnTo=/banks`);
  if (
    !session.user.permissions.includes("bank.branch.view") ||
    !session.user.permissions.includes("bank.policy.view")
  ) {
    return <ForbiddenState />;
  }

  const { branchId: rawBranchId } = await params;
  const branchId = parseId(rawBranchId);
  if (!branchId) notFound();

  const query = await searchParams;
  const drawerParam = first(query, "drawer") as BranchDrawerKind;
  const drawer = DRAWERS.has(drawerParam) ? drawerParam : null;
  const drawerId = parseId(first(query, "id"));

  // 详情页四块数据互不依赖，一次并行拉取（FE-01）；编辑信贷员时追加该记录。
  const [branch, policies, officers, roster, editOfficer] = await Promise.all([
    serverGet<BranchDetailResponse>(`/banks/branches/${branchId}`),
    serverGet<BankPolicyListResponse>(`/banks/branches/${branchId}/policies`),
    serverGet<PaginatedLoanOfficers>(
      `/loan-officers?branch_id=${branchId}&page_size=100&status=all`,
    ),
    serverGet<BankRosterResponse>("/banks/roster"),
    drawer === "officer" && drawerId
      ? serverGet<LoanOfficerResponse>(`/loan-officers/${drawerId}`)
      : Promise.resolve(null),
  ]);

  if (!branch.ok) {
    if (branch.status === 403) return <ForbiddenState />;
    if (branch.status === 404) notFound();
    return (
      <div className="rounded-[10px] border border-border bg-card p-10 text-center">
        <p className="text-[15px] font-bold">机构信息加载失败</p>
        <p className="mt-1 text-[11.5px] text-muted-foreground">
          该机构暂时取不到数据，请稍后重试。
        </p>
        <Link
          href={`/banks/${branchId}`}
          className="mt-3 inline-block text-[11.5px] font-semibold text-primary-text hover:underline"
        >
          重新加载
        </Link>
      </div>
    );
  }

  return (
    <BranchDetailClient
      branch={branch.data}
      policies={policies.ok ? policies.data.items : null}
      officers={officers.ok ? officers.data.items : null}
      roster={roster.ok ? roster.data.items : []}
      permissions={session.user.permissions}
      initialDrawer={drawer}
      initialOfficer={editOfficer?.ok ? editOfficer.data : null}
    />
  );
}
