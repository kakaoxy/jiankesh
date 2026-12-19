"use client";

import type { WorkbenchFinanceResponse, WorkbenchSigningResponse } from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import { formatMonthCn } from "@/lib/workbench-format";
import { ErrorBlock, PeriodBand } from "@/components/custom/workbench/workbench-shared";
import {
  ChartSkeleton,
  LoadingRegion,
  PeriodBandSkeleton,
  SnapshotSkeleton,
  TwoColSkeleton,
} from "@/components/custom/workbench/workbench-skeletons";
import {
  BanksTopCard,
  FinanceSnapshot,
  MySigningCard,
  PeopleTopCard,
  TrendChart,
} from "@/components/custom/workbench/workbench-overview-cards";

type OverviewProps = {
  signing: WorkbenchSigningResponse | null;
  signingLoading: boolean;
  signingError: string | null;
  onRetrySigning: () => void;
  finance: WorkbenchFinanceResponse | null;
  financeLoading: boolean;
  financeError: string | null;
  onRetryFinance: () => void;
  financeAccess: boolean;
  scopeHint: "full" | "self" | null;
  onNavigate: (view: "people" | "banks" | "finance") => void;
};

export function WorkbenchOverview({
  signing,
  signingLoading,
  signingError,
  onRetrySigning,
  finance,
  financeLoading,
  financeError,
  onRetryFinance,
  financeAccess,
  scopeHint,
  onNavigate,
}: OverviewProps) {
  const scope = signing?.scope ?? scopeHint ?? "full";
  const showSnapshot = financeAccess && scope !== "self";
  const monthLabel = formatMonthCn(signing?.month ?? finance?.month ?? "");

  const snapshot = showSnapshot ? (
    <FinanceSnapshot
      finance={finance}
      loading={financeLoading}
      error={financeError}
      onRetry={onRetryFinance}
      monthLabel={monthLabel}
      onOpenFinance={() => onNavigate("finance")}
    />
  ) : null;

  if (signing) {
    return (
      <div className="flex flex-col gap-[18px]">
        <PeriodBand signing={signing} />
        <div
          className={cn(
            "grid items-stretch gap-4",
            showSnapshot && "min-[1181px]:grid-cols-[minmax(0,1.62fr)_minmax(300px,0.82fr)]",
          )}
        >
          <TrendChart signing={signing} />
          {snapshot}
        </div>
        {scope === "self" ? (
          <MySigningCard signing={signing} />
        ) : (
          <div className="grid items-start gap-4 min-[961px]:grid-cols-2">
            <PeopleTopCard signing={signing} onOpen={() => onNavigate("people")} />
            <BanksTopCard signing={signing} onOpen={() => onNavigate("banks")} />
          </div>
        )}
      </div>
    );
  }

  if (signingLoading) {
    return (
      <LoadingRegion label="签单数据加载中">
        <PeriodBandSkeleton />
        <div
          className={cn(
            "grid items-stretch gap-4",
            showSnapshot && "min-[1181px]:grid-cols-[minmax(0,1.62fr)_minmax(300px,0.82fr)]",
          )}
        >
          <ChartSkeleton />
          {showSnapshot ? snapshot : null}
        </div>
        {scope === "self" ? <SnapshotSkeleton /> : <TwoColSkeleton />}
      </LoadingRegion>
    );
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <ErrorBlock
        title="签单数据加载失败"
        message={signingError ?? "签单数据加载失败，请稍后重试。"}
        onRetry={onRetrySigning}
      />
      {showSnapshot ? (
        <div className="grid gap-4 min-[1181px]:grid-cols-2">{snapshot}</div>
      ) : null}
    </div>
  );
}
