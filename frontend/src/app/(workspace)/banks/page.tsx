import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { BanksClient, type BanksDrawerKind } from "./banks-client";
import { ForbiddenState } from "@/components/custom/forbidden-state";
import type { BankRosterResponse, BranchDetailResponse } from "@/lib/api/banks";
import { getCurrentUser } from "@/lib/session";
import { serverGet } from "@/lib/server-api";
import { firstParam, parsePositiveId } from "@/lib/route-params";

export const instant = false;

export const metadata: Metadata = {
  title: "合作银行 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;

const DRAWERS = new Set<BanksDrawerKind>(["bank", "branch", "policy", "officer"]);

export default async function BanksPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/banks");
  if (
    !session.user.permissions.includes("bank.branch.view") ||
    !session.user.permissions.includes("bank.policy.view")
  ) {
    return <ForbiddenState />;
  }

  const params = await searchParams;
  const drawerParam = firstParam(params, "drawer") as BanksDrawerKind;
  const drawer = DRAWERS.has(drawerParam) ? drawerParam : null;
  const drawerId = parsePositiveId(firstParam(params, "id"));
  const bankId = parsePositiveId(firstParam(params, "bank_id"));
  // drawer=bank 的 id 是银行 ID，不能当作机构 ID 预选。
  const branchId =
    parsePositiveId(firstParam(params, "branch_id")) ??
    (drawer && drawer !== "bank" ? drawerId : null);

  // 只读页面数据并行获取；抽屉预填所需的机构详情按需追加同一批请求。
  const [roster, editBranch] = await Promise.all([
    serverGet<BankRosterResponse>("/banks/roster"),
    drawer === "branch" && branchId
      ? serverGet<BranchDetailResponse>(`/banks/branches/${branchId}`)
      : Promise.resolve(null),
  ]);

  return (
    <BanksClient
      roster={roster.ok ? roster.data : null}
      rosterFailed={!roster.ok}
      permissions={session.user.permissions}
      initialDrawer={drawer}
      initialDrawerId={drawerId}
      initialBranch={editBranch?.ok ? editBranch.data : null}
      initialBankId={bankId}
      initialBranchId={branchId}
    />
  );
}
