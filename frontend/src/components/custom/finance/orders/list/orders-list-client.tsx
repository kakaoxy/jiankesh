"use client";

import Link from "next/link";
import { Bell, Download, FileText, RefreshCw, Search, TriangleAlert } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import {
  FinanceFooterNote,
  FinancePageHeader,
  FINANCE_CARD_CLASS,
  FINANCE_LINK_BUTTON_PRIMARY,
} from "@/components/custom/finance/finance-ui";
import { AdvanceDialog } from "@/components/custom/finance/orders/list/advance-dialog";
import { OrdersExportDrawer } from "@/components/custom/finance/orders/list/export-drawer";
import { OrdersKpi } from "@/components/custom/finance/orders/list/orders-kpi";
import {
  ORDERS_LIST_PANEL_ID,
  OrdersFilters,
  OrdersTabs,
} from "@/components/custom/finance/orders/list/orders-toolbar";
import { OrdersPagination, OrdersTable } from "@/components/custom/finance/orders/list/orders-table";
import { useOrdersList } from "@/components/custom/finance/orders/list/use-orders-list";
import type { FinanceOrderListResponse } from "@/lib/api/finance";
import { formatAmount } from "@/lib/finance/format";

export function OrdersListClient({
  initial,
  initialSelectableIds = null,
  failed,
}: {
  initial: FinanceOrderListResponse | null;
  initialSelectableIds?: number[] | null;
  failed: boolean;
}) {
  const {
    data,
    hasCurrentResult,
    loading,
    error,
    tab,
    qInput,
    bankId,
    risk,
    cost,
    advance,
    selectedIds,
    selectableIds,
    selectableIdsReady,
    selectedCount,
    selectedPay,
    selectedSubsidy,
    allSelected,
    someSelected,
    canMark,
    canUnmark,
    selectAllBusy,
    advanceState,
    advanceSubmitting,
    exportOpen,
    exportBusy,
    activeFilters,
    filterSummary,
    eyebrow,
    today,
    items,
    tabs,
    searchPending,
    changeQInput,
    submitSearch,
    changeTab,
    changeBank,
    changeRisk,
    changeCost,
    changeAdvance,
    resetFilters,
    clearSelection,
    toggleRow,
    toggleAll,
    changePage,
    openAdvance,
    closeAdvance,
    confirmAdvance,
    openExport,
    closeExport,
    runExport,
    retry,
  } = useOrdersList({ initial, initialSelectableIds, failed });

  const busy = loading || selectAllBusy;
  const hasRows = items.length > 0;
  // 全量无订单（非筛选造成）与「有数据但筛选无结果」区分，避免给出无意义的「清空筛选」。
  const zeroOrders = data?.total_orders === 0 && activeFilters === 0;

  return (
    <div className="flex flex-col gap-5">
      <FinancePageHeader
        eyebrow={eyebrow}
        title="财务订单"
        description="签单确认即生成财务订单。银行应收与员工应付按政策快照计算，放款后以实际商贷额重算；银行回款与员工付款在订单详情登记。本页汇总并支持筛选、导出与批量标记「垫付补贴」。"
        actions={
          <>
            <ActionButton
              variant="secondary"
              size="lg"
              onClick={openExport}
              disabled={!data || loading || searchPending || Boolean(error) || !hasCurrentResult}
            >
              <Download aria-hidden="true" className="size-4" />
              导出 Excel
            </ActionButton>
            <Link href="/finance/reminders" className={FINANCE_LINK_BUTTON_PRIMARY}>
              <Bell aria-hidden="true" className="size-4" />
              处理到期提醒 · {data?.stats.reminder_count ?? 0}
            </Link>
          </>
        }
      />

      {!data ? (
        loading ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="正在加载财务订单">
            <div className="grid grid-cols-1 gap-4 min-[641px]:grid-cols-2 min-[1380px]:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div
                  key={index}
                  className="h-[142px] animate-pulse rounded-[12px] bg-surface-hover"
                />
              ))}
            </div>
            <div className="h-[360px] animate-pulse rounded-[12px] bg-surface-hover" />
          </div>
        ) : (
          <div className={FINANCE_CARD_CLASS}>
            <ErrorState
              title="财务订单加载失败"
              description={error ?? "服务暂时不可用，请稍后重试。"}
              onRetry={() => void retry()}
            />
          </div>
        )
      ) : (
        <>
          <OrdersKpi stats={data.stats} />

          <section className={FINANCE_CARD_CLASS} aria-labelledby="orders-title">
            <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
              <div>
                <h2
                  id="orders-title"
                  className="m-0 text-[18px] leading-7 font-bold text-foreground"
                >
                  财务订单账簿
                </h2>
                <p className="mt-1 mb-0 text-[13px] leading-[18px] text-muted-foreground">
                  共 {data.total_orders} 张 · 待放款订单显示签单预估，其余为放款后确定值
                </p>
              </div>
              <span className="text-[12px] leading-[18px] text-muted-foreground">
                单位：积分（1 元 = 1 积分）
              </span>
            </div>

            <OrdersTabs tabs={tabs} active={tab} onChange={changeTab} />

            {/* 页签控制的区域：筛选、批量栏、加载/错误、列表/空态与分页；tablist 保持在面板之外。 */}
            <div
              id={ORDERS_LIST_PANEL_ID}
              role="tabpanel"
              aria-labelledby={`orders-tab-${tab}`}
            >
              <OrdersFilters
                qInput={qInput}
                onQInputChange={changeQInput}
                onSearchSubmit={submitSearch}
                bankId={bankId}
                onBankChange={changeBank}
                bankOptions={data.bank_options}
                risk={risk}
                onRiskChange={changeRisk}
                cost={cost}
                onCostChange={changeCost}
                advance={advance}
                onAdvanceChange={changeAdvance}
                filterSummary={filterSummary}
                busy={loading}
              />

              {selectedCount > 0 ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-primary-border bg-primary-soft px-6 py-2.5"
                  role="region"
                  aria-label="批量操作"
                >
                  <div className="min-w-0 text-[13px] leading-[18px]">
                    <b className="font-semibold text-foreground">已选 {selectedCount} 单</b>
                    <span className="ml-2 text-muted-foreground">
                      应付合计{" "}
                      <b className="font-semibold text-foreground tabular-nums">
                        {formatAmount(selectedPay)}
                      </b>{" "}
                      积分 · 其中垫付补贴{" "}
                      <b className="font-semibold text-foreground tabular-nums">
                        {formatAmount(selectedSubsidy)}
                      </b>{" "}
                      积分
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ActionButton
                      size="sm"
                      onClick={() => openAdvance("mark")}
                      disabled={!canMark || advanceSubmitting || selectAllBusy}
                    >
                      标记垫付补贴
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      variant="secondary"
                      onClick={() => openAdvance("unmark")}
                      disabled={!canUnmark || advanceSubmitting || selectAllBusy}
                    >
                      取消垫付补贴
                    </ActionButton>
                    <button
                      type="button"
                      onClick={clearSelection}
                      disabled={advanceSubmitting}
                      className="inline-flex h-8 items-center justify-center rounded-[6px] px-3 text-[13px] leading-[18px] font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      清空选择
                    </button>
                  </div>
                </div>
              ) : null}

              {loading ? (
                <div
                  className="h-[3px] w-full overflow-hidden bg-primary-soft"
                  role="progressbar"
                  aria-label="正在加载财务订单"
                >
                  <div className="h-full w-1/3 animate-pulse bg-primary/60" />
                </div>
              ) : null}

              {error && hasCurrentResult ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-primary-border bg-primary-soft px-6 py-2.5 text-[13px] leading-[18px] text-foreground"
                >
                  <span className="inline-flex items-center gap-2">
                    <TriangleAlert aria-hidden="true" className="size-4 text-primary-text" />
                    {error}
                  </span>
                  <ActionButton size="sm" variant="secondary" onClick={() => void retry()}>
                    <RefreshCw aria-hidden="true" className="size-3.5" />
                    重试
                  </ActionButton>
                </div>
              ) : null}

              {error && !hasCurrentResult ? (
                <ErrorState
                  title="财务订单加载失败"
                  description={error}
                  onRetry={() => void retry()}
                />
              ) : hasRows ? (
                <>
                  <OrdersTable
                    items={items}
                    selectedIds={selectedIds}
                    selectableIds={selectableIds}
                    selectableIdsReady={selectableIdsReady}
                    allSelected={allSelected}
                    someSelected={someSelected}
                    busy={busy}
                    onToggleRow={toggleRow}
                    onToggleAll={() => void toggleAll()}
                  />
                  <OrdersPagination
                    page={data.page}
                    pageSize={data.page_size}
                    total={data.total}
                    busy={loading}
                    onChange={changePage}
                  />
                </>
              ) : zeroOrders ? (
                <EmptyState
                  title="暂无财务订单"
                  description="签单确认后会自动生成财务订单；生成后会按创建时间倒序显示在这里。"
                  icon={<FileText aria-hidden="true" className="size-6" strokeWidth={1.5} />}
                />
              ) : (
                <EmptyState
                  title="没有符合条件的财务订单"
                  description="调整筛选条件，或清空筛选查看全部订单。"
                  icon={<Search aria-hidden="true" className="size-6" strokeWidth={1.5} />}
                  action={
                    <ActionButton variant="secondary" size="sm" onClick={resetFilters}>
                      清空筛选
                    </ActionButton>
                  }
                />
              )}
            </div>
          </section>

          <FinanceFooterNote>
            口径说明：财务订单在签单确认后生成；放款后按放款商贷额与公司端政策快照确定应收（对公 +
            对私 + 对公补贴 + 阶段 + 特别全部计入，与销售政策选对公/对私无关），并按放款商贷额重算销售积分；回款以银行对账单批量导入为主（本期回款导入暂未开放，回款请在订单详情单笔登记），单笔回款与员工付款在订单详情登记；员工付款只记应付/已付总额、不按政策项分配；财务可对订单按单或批量标记「垫付补贴」，标记后按放款商贷额×0.3‰（配置项）加计员工应付、不计入绩效内佣；本页应收、应付、实付、回款与补贴数值均以积分计（1
            元 = 1 积分）；成本金额与备注取自签单确认「政策与成本」，不计入本单应收应付，仅随订单筛选与导出显示；绩效提成单独结算。
          </FinanceFooterNote>
        </>
      )}

      <AdvanceDialog
        mode={advanceState?.mode ?? null}
        targets={advanceState?.targets ?? []}
        skippedCount={advanceState?.skippedCount ?? 0}
        advanceRate={data?.advance_rate ?? "0.3"}
        submitting={advanceSubmitting}
        onClose={closeAdvance}
        onConfirm={() => void confirmAdvance()}
      />

      {data && exportOpen ? (
        <OrdersExportDrawer
          open
          onOpenChange={(next) => {
            if (!next) closeExport();
          }}
          filteredCount={data.total}
          selectedCount={selectedCount}
          activeFilters={activeFilters}
          exportDate={today}
          busy={exportBusy}
          onExport={(scope) => void runExport(scope)}
        />
      ) : null}
    </div>
  );
}
