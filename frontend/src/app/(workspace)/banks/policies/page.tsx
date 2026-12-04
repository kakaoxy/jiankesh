import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PoliciesClient } from "./policies-client";
import { ForbiddenState } from "@/components/custom/forbidden-state";
import { todayInShanghai } from "@/components/custom/banks/bank-utils";
import type {
  BankPolicyListResponse,
  BankRosterResponse,
  PolicyResolveResponse,
} from "@/lib/api/banks";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";

export const instant = false;

export const metadata: Metadata = {
  title: "政策版本 · 合作银行 · 间客权证",
};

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

function parseDate(raw: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : raw;
}

export default async function PoliciesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/banks/policies");
  if (
    !session.user.permissions.includes("bank.branch.view") ||
    !session.user.permissions.includes("bank.policy.view")
  ) {
    return <ForbiddenState />;
  }

  const params = await searchParams;
  const signDate = parseDate(first(params, "sign_date")) ?? todayInShanghai();
  const roster = await serverGet<BankRosterResponse>("/banks/roster");
  const items = roster.ok ? roster.data.items : [];
  const requestedBranchId = parseId(first(params, "branch_id"));
  const branchId =
    requestedBranchId && items.some((item) => item.branch_id === requestedBranchId)
      ? requestedBranchId
      : (items[0]?.branch_id ?? null);

  // 机构、版本与签单日匹配互不依赖，并行取；默认机构由机构列表决定。
  const [policies, resolve] = await Promise.all([
    branchId
      ? serverGet<BankPolicyListResponse>(`/banks/branches/${branchId}/policies`)
      : Promise.resolve(null),
    branchId
      ? serverGet<PolicyResolveResponse>(
          `/banks/branches/${branchId}/policies/resolve?sign_date=${signDate}`,
        )
      : Promise.resolve(null),
  ]);

  return (
    <PoliciesClient
      items={items}
      rosterFailed={!roster.ok}
      initialBranchId={branchId}
      initialSignDate={signDate}
      initialPolicies={policies?.ok ? policies.data.items : null}
      initialResolve={resolve?.ok ? resolve.data : null}
      initialLoadFailed={Boolean(policies && !policies.ok) || Boolean(resolve && !resolve.ok)}
      permissions={session.user.permissions}
    />
  );
}
