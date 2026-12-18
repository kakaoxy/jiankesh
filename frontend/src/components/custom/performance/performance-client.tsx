"use client";

import * as React from "react";

import { ErrorState } from "@/components/custom/empty-state";
import {
  FinancePageHeader,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import {
  fetchPerformanceCalculation,
  fetchPerformanceDebt,
  fetchPerformanceOverview,
  type PerformanceCalculation,
  type PerformanceDebtDetail,
  type PerformanceOverview,
} from "@/lib/api/performance";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

import { PerformanceBatchesView } from "./performance-batches-view";
import {
  PerformanceCalculationDrawer,
  PerformanceDebtModal,
} from "./performance-dialogs";
import { PerformanceHistoryView } from "./performance-history-view";
import { PerformancePointsView } from "./performance-points-view";
import { PerformanceRulesView } from "./performance-rules-view";
import { PERFORMANCE_VIEW_META, type PerformanceView } from "./performance-shared";
import { PerformanceWorkbenchView } from "./performance-workbench-view";

type Props = {
  initialOverview: PerformanceOverview | null;
  failed: boolean;
};

function messageOf(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : "网络异常，请稍后重试。";
}

const DEBT_GONE_MESSAGE = "当前没有待抵扣的待扣明细，可能已被后续结算抵扣。";

export function PerformanceClient({ initialOverview, failed }: Props) {
  const [overview, setOverview] = React.useState<PerformanceOverview | null>(initialOverview);
  const [overviewError, setOverviewError] = React.useState<string | null>(null);
  const [view, setView] = React.useState<PerformanceView>("points");
  const [employeeFilter, setEmployeeFilter] = React.useState("all");
  const [monthFilter, setMonthFilter] = React.useState("all");
  const [batchFilter, setBatchFilter] = React.useState("all");
  const [epoch, setEpoch] = React.useState(0);

  const [calcOpen, setCalcOpen] = React.useState(false);
  const [calcLoading, setCalcLoading] = React.useState(false);
  const [calcError, setCalcError] = React.useState<string | null>(null);
  const [calcData, setCalcData] = React.useState<PerformanceCalculation | null>(null);
  const [calcOrderId, setCalcOrderId] = React.useState<number | null>(null);

  const [debtOpen, setDebtOpen] = React.useState(false);
  const [debtLoading, setDebtLoading] = React.useState(false);
  const [debtError, setDebtError] = React.useState<string | null>(null);
  const [debtData, setDebtData] = React.useState<PerformanceDebtDetail | null>(null);
  const [debtPersonId, setDebtPersonId] = React.useState<number | null>(null);
  const overviewSeqRef = React.useRef(0);
  const calcSeqRef = React.useRef(0);
  const debtSeqRef = React.useRef(0);

  const scopeTag =
    overview?.scope.min_month && overview.scope.max_month
      ? `${overview.scope.min_month} 至 ${overview.scope.max_month} 签单月 · ${overview.scope.receipt_batch_count} 个回款批`
      : "暂无签单月";

  const refreshOverview = React.useCallback(async () => {
    const seq = ++overviewSeqRef.current;
    try {
      const next = await fetchPerformanceOverview();
      if (seq !== overviewSeqRef.current) return;
      setOverview(next);
      setOverviewError(null);
    } catch (caught) {
      if (seq !== overviewSeqRef.current) return;
      setOverviewError(messageOf(caught));
    }
  }, []);

  const notifyDataChanged = React.useCallback(() => {
    setEpoch((value) => value + 1);
    void refreshOverview();
  }, [refreshOverview]);

  async function loadCalculation(orderId: number) {
    const seq = ++calcSeqRef.current;
    setCalcOpen(true);
    setCalcOrderId(orderId);
    setCalcLoading(true);
    setCalcError(null);
    setCalcData(null);
    try {
      const next = await fetchPerformanceCalculation(orderId);
      if (seq !== calcSeqRef.current) return;
      setCalcData(next);
    } catch (caught) {
      if (seq !== calcSeqRef.current) return;
      setCalcData(null);
      setCalcError(messageOf(caught));
    } finally {
      if (seq === calcSeqRef.current) setCalcLoading(false);
    }
  }

  async function loadDebt(personId: number) {
    const seq = ++debtSeqRef.current;
    setDebtOpen(true);
    setDebtPersonId(personId);
    setDebtLoading(true);
    setDebtError(null);
    setDebtData(null);
    try {
      const next = await fetchPerformanceDebt(personId);
      if (seq !== debtSeqRef.current) return;
      setDebtData(next);
    } catch (caught) {
      if (seq !== debtSeqRef.current) return;
      setDebtData(null);
      // 待扣可能已被后续结算抵扣完（后端 404），不按网络异常提示。
      setDebtError(
        caught instanceof ApiError && caught.status === 404
          ? DEBT_GONE_MESSAGE
          : messageOf(caught),
      );
    } finally {
      if (seq === debtSeqRef.current) setDebtLoading(false);
    }
  }

  function closeCalculation() {
    calcSeqRef.current += 1;
    setCalcOpen(false);
    setCalcLoading(false);
    setCalcData(null);
    setCalcError(null);
    setCalcOrderId(null);
  }

  function closeDebt() {
    debtSeqRef.current += 1;
    setDebtOpen(false);
    setDebtLoading(false);
    setDebtData(null);
    setDebtError(null);
    setDebtPersonId(null);
  }

  function openPending(personId: number, month: string) {
    setEmployeeFilter(String(personId));
    setMonthFilter(month);
    setBatchFilter("all");
    setView("workbench");
  }

  function openHistory(personId: number, month = "all") {
    setEmployeeFilter(String(personId));
    setMonthFilter(month);
    setView("history");
  }

  function openBatch(batchKey: string) {
    setEmployeeFilter("all");
    setMonthFilter("all");
    setBatchFilter(batchKey);
    setView("workbench");
  }

  function goView(next: PerformanceView) {
    setView(next);
  }

  const meta = PERFORMANCE_VIEW_META[view];
  const header = (
    <FinancePageHeader
      eyebrow="财务与绩效 · 绩效佣金"
      title={meta.title}
      description={meta.lede}
      actions={<FinancePill tone="grey">{scopeTag}</FinancePill>}
    />
  );

  if ((failed && !overview) || (!overview && overviewError)) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <section className="rounded-[12px] border border-border bg-card shadow-subtle">
          <ErrorState
            title="绩效佣金加载失败"
            description={overviewError ?? "暂时无法获取绩效佣金数据，请稍后重试。"}
            onRetry={() => void refreshOverview()}
          />
        </section>
      </div>
    );
  }
  if (!overview) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <div className="grid min-h-[360px] place-items-center rounded-[12px] border border-border bg-card text-[13px] text-muted-foreground shadow-subtle">
          正在加载绩效数据…
        </div>
      </div>
    );
  }

  const tabs: { key: PerformanceView; label: string; mini: string }[] = [
    { key: "points", label: "员工月度点数", mini: "核心" },
    {
      key: "workbench",
      label: "订单结算",
      mini: String(overview.tab_badges.pending_orders),
    },
    {
      key: "history",
      label: "已结算与调整",
      mini: String(overview.tab_badges.settled_entries),
    },
    {
      key: "batches",
      label: "银行回款批次",
      mini: String(overview.tab_badges.batches),
    },
    { key: "rules", label: "规则与口径", mini: "配置" },
  ];

  return (
    <div className="flex flex-col gap-[18px]">
      {header}
      {overviewError ? (
        <div role="status" className="rounded-[8px] border border-pill-amber-ink/20 bg-pill-amber px-3 py-2 text-[12px] text-pill-amber-ink">
          总览刷新失败：{overviewError}
          <button
            type="button"
            className="ml-2 underline underline-offset-2"
            onClick={() => void refreshOverview()}
          >
            重试
          </button>
        </div>
      ) : null}
      <nav aria-label="绩效佣金视图" className="flex items-center gap-0.5 overflow-x-auto border-b border-border">
        {tabs.map((tab) => {
          const active = view === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => goView(tab.key)}
              className={cn(
                "inline-flex h-[42px] shrink-0 items-center gap-2 rounded-[4px] border-0 border-b-2 border-transparent bg-transparent px-3.5 text-[14px] leading-5 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                active &&
                  "border-b-primary font-semibold text-primary-text hover:text-primary-text",
              )}
            >
              {tab.label}
              <span
                className={cn(
                  "inline-flex h-[18px] items-center rounded-full bg-surface px-1.5 text-[12px] leading-[18px] font-medium text-muted-foreground",
                  active && "bg-primary-soft text-primary-text",
                )}
              >
                {tab.mini}
              </span>
            </button>
          );
        })}
      </nav>

      {view === "points" ? (
        <PerformancePointsView
          data={overview}
          employeeFilter={employeeFilter}
          onEmployeeChange={setEmployeeFilter}
          onDrillPending={openPending}
          onDrillHistory={(personId, month) => openHistory(personId, month)}
          onOpenDebt={(personId) => void loadDebt(personId)}
        />
      ) : null}
      {view === "workbench" ? (
        <PerformanceWorkbenchView
          employeeFilter={employeeFilter}
          monthFilter={monthFilter}
          batchFilter={batchFilter}
          onEmployeeFilter={setEmployeeFilter}
          onMonthFilter={setMonthFilter}
          onBatchFilter={setBatchFilter}
          epoch={epoch}
          onOpenDebt={(personId) => void loadDebt(personId)}
          onOpenCalculation={(orderId) => void loadCalculation(orderId)}
          onDataChanged={notifyDataChanged}
        />
      ) : null}
      {view === "history" ? (
        <PerformanceHistoryView
          employeeFilter={employeeFilter}
          monthFilter={monthFilter}
          onEmployeeFilter={setEmployeeFilter}
          onMonthFilter={setMonthFilter}
          epoch={epoch}
          employees={overview.employee_options}
          months={overview.month_options}
        />
      ) : null}
      {view === "batches" ? (
        <PerformanceBatchesView epoch={epoch} onOpenBatch={openBatch} />
      ) : null}
      {view === "rules" ? <PerformanceRulesView onDataChanged={notifyDataChanged} /> : null}

      <footer className="flex flex-wrap items-center justify-between gap-3 px-0.5 pb-2 text-[12px] leading-[18px] text-muted-foreground">
        <span>口径：点数按签单月定档；佣金按单结算；取消回调挂本人待扣，后续结算自动抵扣。</span>
        <span>当前范围：{scopeTag}</span>
      </footer>

      <PerformanceCalculationDrawer
        open={calcOpen}
        loading={calcLoading}
        error={calcError}
        data={calcData}
        onClose={closeCalculation}
        onRetry={() => {
          if (calcOrderId !== null) void loadCalculation(calcOrderId);
        }}
      />
      <PerformanceDebtModal
        open={debtOpen}
        loading={debtLoading}
        error={debtError}
        data={debtData}
        onClose={closeDebt}
        onRetry={() => {
          if (debtPersonId !== null) void loadDebt(debtPersonId);
        }}
        onOpenHistory={(personId) => {
          closeDebt();
          openHistory(personId);
        }}
      />
    </div>
  );
}
