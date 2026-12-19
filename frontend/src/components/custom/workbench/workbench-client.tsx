"use client";

import * as React from "react";
import { CalendarDays, ChevronDown } from "lucide-react";

import { FinancePageHeader } from "@/components/custom/finance/finance-ui";
import { ApiError } from "@/lib/api-client";
import {
  fetchWorkbenchFinance,
  fetchWorkbenchSigning,
  type WorkbenchFinanceResponse,
  type WorkbenchSigningResponse,
} from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import { formatMonthCn } from "@/lib/workbench-format";
import { WorkbenchBanksView } from "@/components/custom/workbench/workbench-banks";
import { WorkbenchFinanceView } from "@/components/custom/workbench/workbench-finance";
import { WorkbenchGroupsDialog } from "@/components/custom/workbench/workbench-groups-dialog";
import { WorkbenchOverview } from "@/components/custom/workbench/workbench-overview";
import { WorkbenchPeopleView } from "@/components/custom/workbench/workbench-people";

type WorkbenchView = "overview" | "people" | "banks" | "finance";

const VIEW_ORDER: WorkbenchView[] = ["overview", "people", "banks", "finance"];

const VIEW_LABEL: Record<WorkbenchView, string> = {
  overview: "总览",
  people: "个人签单",
  banks: "银行签单",
  finance: "财务情况",
};

const VIEW_HEAD: Record<WorkbenchView, { title: string; description: string }> = {
  overview: {
    title: "工作台",
    description: "查看签单进展、银行贡献与本月财务。个人、银行和财务按同一时间口径汇总。",
  },
  people: {
    title: "个人签单",
    description: "按报单人查看今日、本周累计与本月累计签单；金额为签单商贷额。",
  },
  banks: {
    title: "银行签单",
    description: "按签单机构查看今日、本周累计与本月累计签单；金额为签单商贷额，单位万元。",
  },
  finance: {
    title: "财务情况",
    description: "每月垫款、公司垫款、银行应收与个人应付按月核对。财务数值沿用财务订单口径，以积分计。",
  },
};

function loadErrorText(error: unknown): string {
  if (error instanceof ApiError) return error.message || "加载失败，请稍后重试。";
  return "网络异常，请稍后重试。";
}

export function WorkbenchClient({
  initialSigning,
  initialFinance,
  signingFailed,
  financeFailed,
  financeAccess,
  initialMonth,
}: {
  initialSigning: WorkbenchSigningResponse | null;
  initialFinance: WorkbenchFinanceResponse | null;
  signingFailed: boolean;
  financeFailed: boolean;
  financeAccess: boolean;
  initialMonth: string;
}) {
  const [view, setView] = React.useState<WorkbenchView>("overview");
  const [month, setMonth] = React.useState(
    initialSigning?.month ?? initialFinance?.month ?? initialMonth,
  );
  const [availableMonths, setAvailableMonths] = React.useState<string[]>(() => {
    const list = initialSigning?.available_months ?? [];
    if (list.length === 0) return [initialMonth];
    return list.includes(initialMonth) ? list : [...list, initialMonth];
  });
  const [signing, setSigning] = React.useState<WorkbenchSigningResponse | null>(initialSigning);
  const [signingLoading, setSigningLoading] = React.useState(false);
  const [signingError, setSigningError] = React.useState<string | null>(() =>
    initialSigning ? null : signingFailed ? "签单数据加载失败，请稍后重试。" : null,
  );
  const [scopeHint, setScopeHint] = React.useState<"full" | "self" | null>(
    initialSigning?.scope ?? null,
  );
  const [financeAllowed, setFinanceAllowed] = React.useState(financeAccess);
  const [finance, setFinance] = React.useState<WorkbenchFinanceResponse | null>(
    financeAccess ? initialFinance : null,
  );
  const [financeLoading, setFinanceLoading] = React.useState(false);
  const [financeError, setFinanceError] = React.useState<string | null>(() =>
    financeAccess && !initialFinance && financeFailed ? "财务数据加载失败，请稍后重试。" : null,
  );
  const [groupsOpen, setGroupsOpen] = React.useState(false);
  const signingSeq = React.useRef(0);
  const financeSeq = React.useRef(0);
  const monthRef = React.useRef(month);
  const financeAllowedRef = React.useRef(financeAllowed);

  React.useEffect(() => {
    monthRef.current = month;
  }, [month]);
  React.useEffect(() => {
    financeAllowedRef.current = financeAllowed;
  }, [financeAllowed]);

  React.useEffect(
    () => () => {
      signingSeq.current += 1;
      financeSeq.current += 1;
    },
    [],
  );

  const runSigningRequest = React.useCallback((targetMonth: string) => {
    const seq = ++signingSeq.current;
    setSigningLoading(true);
    fetchWorkbenchSigning(targetMonth).then(
      (data) => {
        if (seq !== signingSeq.current) return;
        setSigning(data);
        setScopeHint(data.scope);
        setSigningLoading(false);
        setSigningError(null);
        const nextMonths = [...data.available_months];
        if (!nextMonths.includes(data.month)) nextMonths.unshift(data.month);
        setAvailableMonths(nextMonths);
      },
      (error: unknown) => {
        if (seq !== signingSeq.current) return;
        setSigningLoading(false);
        setSigningError(loadErrorText(error));
      },
    );
  }, []);

  const runFinanceRequest = React.useCallback((targetMonth: string) => {
    const seq = ++financeSeq.current;
    setFinanceLoading(true);
    fetchWorkbenchFinance(targetMonth).then(
      (data) => {
        if (seq !== financeSeq.current) return;
        setFinance(data);
        setFinanceLoading(false);
        setFinanceError(null);
      },
      (error: unknown) => {
        if (seq !== financeSeq.current) return;
        if (error instanceof ApiError && error.status === 403) {
          financeSeq.current += 1;
          financeAllowedRef.current = false;
          setFinanceAllowed(false);
          setFinance(null);
          setFinanceLoading(false);
          setFinanceError(null);
          setGroupsOpen(false);
          setView((current) => (current === "finance" ? "overview" : current));
          return;
        }
        setFinanceLoading(false);
        setFinanceError(loadErrorText(error));
      },
    );
  }, []);

  const changeMonth = React.useCallback(
    (nextMonth: string) => {
      if (!nextMonth || nextMonth === month) return;
      monthRef.current = nextMonth;
      setMonth(nextMonth);
      setSigning(null);
      setSigningError(null);
      runSigningRequest(nextMonth);
      if (financeAllowed) {
        setFinance(null);
        setFinanceError(null);
        runFinanceRequest(nextMonth);
      } else {
        financeSeq.current += 1;
        setFinance(null);
        setFinanceLoading(false);
        setFinanceError(null);
      }
    },
    [month, financeAllowed, runSigningRequest, runFinanceRequest],
  );

  const retrySigning = React.useCallback(() => {
    setSigning(null);
    setSigningError(null);
    runSigningRequest(month);
  }, [month, runSigningRequest]);

  const retryFinance = React.useCallback(() => {
    if (!financeAllowed) return;
    setFinance(null);
    setFinanceError(null);
    runFinanceRequest(month);
  }, [financeAllowed, month, runFinanceRequest]);

  const handleGroupsChanged = React.useCallback(() => {
    // 分组写请求可能在切月后才返回：始终刷新最新月份，不能使用提交时捕获的旧 month。
    const targetMonth = monthRef.current;
    setSigning(null);
    setSigningError(null);
    runSigningRequest(targetMonth);
    if (financeAllowedRef.current) {
      setFinance(null);
      setFinanceError(null);
      runFinanceRequest(targetMonth);
    }
  }, [runFinanceRequest, runSigningRequest]);

  const activeView: WorkbenchView = view === "finance" && !financeAllowed ? "overview" : view;
  const visibleViews = financeAllowed
    ? VIEW_ORDER
    : VIEW_ORDER.filter((item) => item !== "finance");
  const head = VIEW_HEAD[activeView];
  const monthOptions = availableMonths.includes(month) ? availableMonths : [month, ...availableMonths];

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % visibleViews.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + visibleViews.length) % visibleViews.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = visibleViews.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = visibleViews[nextIndex];
    if (!next) return;
    setView(next);
    document.getElementById(`workbench-tab-${next}`)?.focus();
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <FinancePageHeader
        eyebrow="总览 · WORKBENCH"
        title={head.title}
        description={head.description}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="relative inline-flex items-center">
              <CalendarDays
                aria-hidden="true"
                className="pointer-events-none absolute left-3 size-[15px] text-muted-foreground"
              />
              <select
                aria-label="统计月份"
                value={month}
                onChange={(event) => changeMonth(event.target.value)}
                className="h-9 cursor-pointer appearance-none rounded-[6px] border border-border bg-card pr-8 pl-9 text-[13px] leading-[18px] font-medium whitespace-nowrap text-foreground shadow-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                {monthOptions.map((item) => (
                  <option key={item} value={item}>
                    {formatMonthCn(item)}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 size-4 text-muted-foreground"
              />
            </span>
            {signing?.as_of ? (
              <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
                截至 {signing.as_of}
              </span>
            ) : null}
          </div>
        }
      />

      <div
        role="tablist"
        aria-label="工作台视图"
        className="flex items-center gap-0.5 overflow-x-auto border-b border-border"
      >
        {visibleViews.map((item, index) => {
          const active = item === activeView;
          return (
            <button
              key={item}
              id={`workbench-tab-${item}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={active ? `workbench-panel-${item}` : undefined}
              aria-current={active ? "page" : undefined}
              tabIndex={active ? 0 : -1}
              onClick={() => setView(item)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "inline-flex h-[43px] items-center gap-2 border-b-2 border-transparent px-[15px] text-[14px] leading-5 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-focus max-[640px]:px-3",
                active && "border-primary font-semibold text-primary-text hover:text-primary-text",
              )}
            >
              {VIEW_LABEL[item]}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`workbench-panel-${activeView}`}
        aria-labelledby={`workbench-tab-${activeView}`}
      >
        {activeView === "overview" ? (
          <WorkbenchOverview
            signing={signing}
            signingLoading={signingLoading}
            signingError={signingError}
            onRetrySigning={retrySigning}
            finance={finance}
            financeLoading={financeLoading}
            financeError={financeError}
            onRetryFinance={retryFinance}
            financeAccess={financeAllowed}
            scopeHint={scopeHint}
            onNavigate={(target) => setView(target)}
          />
        ) : activeView === "people" ? (
          <WorkbenchPeopleView
            signing={signing}
            loading={signingLoading}
            error={signingError}
            onRetry={retrySigning}
            onManageGroups={() => setGroupsOpen(true)}
          />
        ) : activeView === "banks" ? (
          <WorkbenchBanksView
            signing={signing}
            loading={signingLoading}
            error={signingError}
            onRetry={retrySigning}
          />
        ) : (
          <WorkbenchFinanceView
            finance={finance}
            loading={financeLoading}
            error={financeError}
            onRetry={retryFinance}
          />
        )}
      </div>

      {financeAllowed && groupsOpen ? (
        <WorkbenchGroupsDialog
          open={groupsOpen}
          onOpenChange={setGroupsOpen}
          onChanged={handleGroupsChanged}
        />
      ) : null}
    </div>
  );
}
