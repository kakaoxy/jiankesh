import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { FinanceImportsClient } from "@/components/custom/finance/imports/imports-client";
import type { FinanceImportBatchDetail, FinanceImportListResponse } from "@/lib/api/finance";
import { firstParam, parsePositiveId } from "@/lib/route-params";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

export const instant = false;

export const metadata: Metadata = {
  title: "回款导入 · 间客权证",
};

type SearchParams = Record<string, string | string[] | undefined>;

export default async function FinanceImportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getCurrentUser();
  if (!session) redirect("/login?returnTo=/finance/imports");
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }

  const listResult = await serverGet<FinanceImportListResponse>("/finance/imports");
  if (!listResult.ok) {
    return <FinanceImportsClient initialList={null} initialDetail={null} initialFailed />;
  }

  const list = listResult.data;
  const params = await searchParams;
  const requested = parsePositiveId(firstParam(params, "batch"));
  const targetId =
    requested !== null && list.items.some((item) => item.id === requested)
      ? requested
      : list.latest_id;

  if (targetId === null) {
    return <FinanceImportsClient initialList={list} initialDetail={null} initialFailed={false} />;
  }
  const detailResult = await serverGet<FinanceImportBatchDetail>(
    `/finance/imports/${targetId}`,
  );
  return (
    <FinanceImportsClient
      initialList={list}
      initialDetail={detailResult.ok ? detailResult.data : null}
      initialFailed={!detailResult.ok}
    />
  );
}
