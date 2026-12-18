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

function importsPath(batchId?: number | null): string {
  return batchId ? `/finance/imports?batch=${batchId}` : "/finance/imports";
}

export default async function FinanceImportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [session, params] = await Promise.all([getCurrentUser(), searchParams]);
  const requested = parsePositiveId(firstParam(params, "batch"));
  if (!session) {
    redirect(`/login?returnTo=${encodeURIComponent(importsPath(requested))}`);
  }
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }

  const listResult = await serverGet<FinanceImportListResponse>("/finance/imports");
  if (!listResult.ok) {
    if (listResult.status === 401) {
      redirect(
        `/login?returnTo=${encodeURIComponent(importsPath(requested))}&reason=expired`,
      );
    }
    if (listResult.status === 403) return <ForbiddenState />;
    return (
      <FinanceImportsClient initialList={null} initialDetail={null} initialTargetId={requested} />
    );
  }

  const list = listResult.data;
  const targetId =
    requested !== null && list.items.some((item) => item.id === requested)
      ? requested
      : list.latest_id;

  if (targetId === null) {
    return (
      <FinanceImportsClient initialList={list} initialDetail={null} initialTargetId={null} />
    );
  }
  const detailResult = await serverGet<FinanceImportBatchDetail>(
    `/finance/imports/${targetId}`,
  );
  if (!detailResult.ok) {
    if (detailResult.status === 401) {
      redirect(`/login?returnTo=${encodeURIComponent(importsPath(targetId))}&reason=expired`);
    }
    if (detailResult.status === 403) return <ForbiddenState />;
  }
  return (
    <FinanceImportsClient
      initialList={list}
      initialDetail={detailResult.ok ? detailResult.data : null}
      initialTargetId={targetId}
    />
  );
}
