"use client";

import * as React from "react";

import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import {
  FinanceSelect,
  FINANCE_TABLE_CLASS,
  FINANCE_TD_CLASS,
  FINANCE_TH_CLASS,
} from "@/components/custom/finance/finance-ui";
import { ApiError } from "@/lib/api-client";
import {
  fetchPerformanceHistory,
  type PerformanceEmployeeOption,
  type PerformanceFilterOption,
  type PerformanceHistoryResponse,
  type PerformanceHistoryRow,
} from "@/lib/api/performance";
import { cn } from "@/lib/utils";

import {
  employeeOptions,
  formatDateTime,
  formatSignedYuan,
  formatYuan,
  isZeroMoney,
  monthOptions,
  optionValueToId,
} from "./performance-shared";
import { CardSub, CardTitle, DataCard, RoleChip } from "./performance-ui";

function messageOf(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : "网络异常，请稍后重试。";
}

export function PerformanceHistoryView({
  employeeFilter,
  monthFilter,
  onEmployeeFilter,
  onMonthFilter,
  epoch,
  employees,
  months,
}: {
  employeeFilter: string;
  monthFilter: string;
  onEmployeeFilter: (value: string) => void;
  onMonthFilter: (value: string) => void;
  epoch: number;
  employees: PerformanceEmployeeOption[];
  months: PerformanceFilterOption[];
}) {
  const [data, setData] = React.useState<PerformanceHistoryResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [retryNonce, setRetryNonce] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    // 筛选或重试开启新一轮请求，先进入加载态并清掉旧错误。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchPerformanceHistory({
      employee_id: optionValueToId(employeeFilter),
      month: monthFilter === "all" ? null : monthFilter,
    })
      .then((next) => {
        if (!cancelled) setData(next);
      })
      .catch((caught) => {
        if (!cancelled) setError(messageOf(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [employeeFilter, monthFilter, epoch, retryNonce]);

  const employeeSelect = employeeOptions(
    (data?.employees ?? employees).map((item) => ({
      value: item.value,
      label: `${item.label} · ${item.roles.join("、")}`,
    })),
  );
  const monthSelect = monthOptions(data?.months ?? months);
  const rows = data?.rows ?? [];

  return (
    <div className="flex flex-col gap-4">
      <DataCard padded>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle small="原结算永远不改">已结算订单与回调</CardTitle>
            <CardSub>
              已结算记录保留原金额；订单取消后该员工签单月点数可能降档，整月已结订单一起产生回调。回调先挂在本人待扣，下一次任意汇总结算自动抵扣。
            </CardSub>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
              员工
              <FinanceSelect
                value={employeeFilter}
                onChange={onEmployeeFilter}
                options={employeeSelect}
                ariaLabel="按员工筛选已结算记录"
                className="w-[200px]"
                disabled={loading}
              />
            </label>
            <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
              签单月
              <FinanceSelect
                value={monthFilter}
                onChange={onMonthFilter}
                options={monthSelect}
                ariaLabel="按签单月筛选已结算记录"
                className="w-[160px]"
                disabled={loading}
              />
            </label>
          </div>
        </div>
        {error ? (
          <div className="mt-3 rounded-[10px] border border-border">
            <ErrorState
              title="已结算与调整加载失败"
              description={error}
              onRetry={() => setRetryNonce((value) => value + 1)}
            />
          </div>
        ) : loading ? (
          <div
            role="status"
            className="mt-4 grid min-h-[160px] place-items-center text-[13px] text-muted-foreground"
          >
            正在加载已结算与调整…
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[8px] border border-border bg-surface-group px-3.5 py-2.5 text-[13px] leading-[19px] text-muted-foreground">
              <span>
                <span className="mr-1">已结算笔数</span>
                <b className="font-semibold text-foreground">{data?.recap.entry_count ?? 0} 条</b>
              </span>
              <span>·</span>
              <span>
                <span className="mr-1">原结算</span>
                <b className="font-semibold text-foreground">
                  {formatYuan(data?.recap.original_total ?? "0.00")}
                </b>
              </span>
              <span>·</span>
              <span>
                <span className="mr-1">调整</span>
                <b className="font-semibold text-danger-deep">
                  {formatSignedYuan(data?.recap.adjustment_total ?? "0.00")}
                </b>
              </span>
              <span>·</span>
              <span>
                <span className="mr-1">当前净额</span>
                <b className="font-semibold text-foreground">
                  {formatYuan(data?.recap.net_total ?? "0.00")}
                </b>
              </span>
            </div>
            {rows.length === 0 ? (
              <EmptyState
                title="当前筛选下没有已结算订单"
                description="先在“订单结算”里确认一笔汇总结算，再回来看历史和回调。"
                className="min-h-[200px]"
              />
            ) : (
              <>
                <div className="mt-3 hidden overflow-x-auto min-[641px]:block">
                  <table
                    className={cn(FINANCE_TABLE_CLASS, "min-w-[1100px]")}
                    aria-label="已结算订单与回调"
                  >
                    <colgroup>
                      <col className="w-[15%]" />
                      <col className="w-[14%]" />
                      <col className="w-[21%]" />
                      <col className="w-[14%]" />
                      <col className="w-[14%]" />
                      <col className="w-[14%]" />
                      <col className="w-[8%]" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th scope="col" className={FINANCE_TH_CLASS}>订单 / 签单月</th>
                        <th scope="col" className={FINANCE_TH_CLASS}>员工 / 角色</th>
                        <th scope="col" className={FINANCE_TH_CLASS}>签单月点数</th>
                        <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>原结算</th>
                        <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>调整（回调）</th>
                        <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>当前净额</th>
                        <th scope="col" className={FINANCE_TH_CLASS}>状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <HistoryRow key={row.key} row={row} />
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex flex-col gap-3 min-[641px]:hidden">
                  {rows.map((row) => (
                    <HistoryMobileRow key={`${row.key}-mobile`} row={row} />
                  ))}
                </div>
                <p className="mt-3 mb-0 text-[12px] leading-[18px] text-muted-foreground">
                  调整来自取消、签单金额/归属或计佣资格变化后按当前有效目标重算的结果，具体原因以每行说明为准。只对已结算过的订单生成回调；未结算订单直接按当前结果展示，不产生历史差额。
                </p>
              </>
            )}
          </>
        )}
      </DataCard>

      <DataCard className="overflow-hidden">
        <div className="px-5 pt-4 pb-3">
          <CardTitle
            small={
              loading ? "加载中…" : error ? "—" : `${data?.settlement_records.length ?? 0} 笔`
            }
          >
            汇总结算记录
          </CardTitle>
          <CardSub>每次财务确认的结算；单据号固定，不因后续回调改写。</CardSub>
        </div>
        {loading ? (
          <div
            role="status"
            className="px-5 pb-8 text-center text-[13px] text-muted-foreground"
          >
            正在加载汇总结算记录…
          </div>
        ) : error ? (
          <div className="px-5 pb-8 text-center text-[13px] text-muted-foreground">
            汇总结算记录暂未加载，请重试。
          </div>
        ) : data && data.settlement_records.length > 0 ? (
          <>
            <div className="hidden overflow-x-auto min-[641px]:block">
              <table
                className={cn(FINANCE_TABLE_CLASS, "min-w-[820px]")}
                aria-label="汇总结算记录"
              >
                <colgroup>
                  <col className="w-[16%]" />
                  <col className="w-[20%]" />
                  <col className="w-[20%]" />
                  <col className="w-[16%]" />
                  <col className="w-[14%]" />
                  <col className="w-[14%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={FINANCE_TH_CLASS}>结算单</th>
                    <th scope="col" className={FINANCE_TH_CLASS}>操作 / 时间</th>
                    <th scope="col" className={FINANCE_TH_CLASS}>覆盖签单月</th>
                    <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>确认条数</th>
                    <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>抵扣</th>
                    <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>实发</th>
                  </tr>
                </thead>
                <tbody>
                  {data.settlement_records.map((record) => (
                    <tr key={record.batch_no} className="hover:bg-surface-hover">
                      <td className={cn(FINANCE_TD_CLASS, "pl-5 font-mono font-semibold")}>
                        {record.batch_no}
                      </td>
                      <td className={FINANCE_TD_CLASS}>
                        <div>{record.operator_name ?? "—"}</div>
                        <div className="mt-0.5 text-[12px] text-muted-foreground">
                          {formatDateTime(record.settled_at)}
                        </div>
                      </td>
                      <td className={FINANCE_TD_CLASS}>{record.month_labels.join("、")}</td>
                      <td className={cn(FINANCE_TD_CLASS, "text-right")}>{record.line_count} 条</td>
                      <td className={cn(FINANCE_TD_CLASS, "text-right font-mono")}>
                        {formatYuan(record.withheld_amount)}
                      </td>
                      <td className={cn(FINANCE_TD_CLASS, "text-right font-mono font-semibold text-primary-text")}>
                        {formatYuan(record.paid_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 p-4 min-[641px]:hidden">
              {data.settlement_records.map((record) => (
                <article key={`${record.batch_no}-mobile`} className="rounded-[10px] border border-border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <b className="font-mono">{record.batch_no}</b>
                    <b className="font-mono text-primary-text">实发 {formatYuan(record.paid_amount)}</b>
                  </div>
                  <p className="mt-2 mb-0 text-[12px] leading-[18px] text-muted-foreground">
                    {record.operator_name ?? "—"} · {formatDateTime(record.settled_at)}
                  </p>
                  <p className="mt-1 mb-0 text-[12px] leading-[18px] text-muted-foreground">
                    覆盖 {record.month_labels.join("、")} · {record.line_count} 条 · 抵扣{" "}
                    {formatYuan(record.withheld_amount)}
                  </p>
                </article>
              ))}
            </div>
          </>
        ) : (
          <div className="px-5 pb-8 text-center text-[13px] text-muted-foreground">
            还没有汇总结算记录
          </div>
        )}
      </DataCard>
    </div>
  );
}

function pointClass(row: PerformanceHistoryRow): string {
  return row.point_changed ? "text-danger-deep" : "text-primary-text";
}

function HistoryRow({ row }: { row: PerformanceHistoryRow }) {
  const hasAdjustment = !isZeroMoney(row.adjustment_amount);
  return (
    <tr className="hover:bg-surface-hover">
      <td className={cn(FINANCE_TD_CLASS, "pl-5")}>
        <div className="font-mono text-[13px] font-semibold">{row.order_no}</div>
        <div className="mt-0.5 text-[12px] text-muted-foreground">{row.month_label}</div>
      </td>
      <td className={FINANCE_TD_CLASS}>
        <div className="flex flex-col items-start gap-1">
          <span className="font-semibold">{row.person_name}</span>
          <RoleChip role={row.role} label={row.role_label} />
        </div>
      </td>
      <td className={FINANCE_TD_CLASS}>
        <b className={cn("font-mono font-semibold", pointClass(row))}>{row.point_display}</b>
        <div className="mt-0.5 text-[12px] leading-[17px] text-muted-foreground">{row.point_note}</div>
      </td>
      <td className={cn(FINANCE_TD_CLASS, "text-right font-mono")}>
        {isZeroMoney(row.original_settled_amount) ? "—" : formatYuan(row.original_settled_amount)}
      </td>
      <td className={cn(FINANCE_TD_CLASS, "text-right font-mono", row.adjustment_amount.startsWith("-") ? "text-danger-deep" : "text-primary-text")}>
        {hasAdjustment ? formatSignedYuan(row.adjustment_amount) : "—"}
      </td>
      <td className={cn(FINANCE_TD_CLASS, "text-right font-mono")}>{formatYuan(row.net_amount)}</td>
      <td className={FINANCE_TD_CLASS}>
        <span
          className={cn(
            "inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-[12px] font-semibold whitespace-nowrap",
            row.status_tone === "amber"
              ? "bg-pill-amber text-pill-amber-ink"
              : "bg-pill-green text-pill-green-ink",
          )}
        >
          <span aria-hidden="true" className="size-[5px] rounded-full bg-current" />
          {row.status_label}
        </span>
      </td>
    </tr>
  );
}

function HistoryMobileRow({ row }: { row: PerformanceHistoryRow }) {
  const hasAdjustment = !isZeroMoney(row.adjustment_amount);
  return (
    <article className="rounded-[10px] border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <b className="block font-mono text-[13px]">{row.order_no}</b>
          <span className="mt-0.5 block text-[12px] text-muted-foreground">{row.month_label}</span>
        </div>
        <span
          className={cn(
            "inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-[12px] font-semibold whitespace-nowrap",
            row.status_tone === "amber"
              ? "bg-pill-amber text-pill-amber-ink"
              : "bg-pill-green text-pill-green-ink",
          )}
        >
          {row.status_label}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <b>{row.person_name}</b>
        <RoleChip role={row.role} label={row.role_label} />
        <b className={cn("font-mono text-[13px]", pointClass(row))}>{row.point_display}</b>
      </div>
      <p className="mt-1 mb-0 text-[12px] leading-[18px] text-muted-foreground">{row.point_note}</p>
      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-divider-soft pt-3 text-[13px]">
        <span>
          <span className="block text-[12px] text-muted-foreground">原结算</span>
          <b className="font-mono">
            {isZeroMoney(row.original_settled_amount) ? "—" : formatYuan(row.original_settled_amount)}
          </b>
        </span>
        <span>
          <span className="block text-[12px] text-muted-foreground">调整</span>
          <b className={cn("font-mono", row.adjustment_amount.startsWith("-") ? "text-danger-deep" : "text-primary-text")}>
            {hasAdjustment ? formatSignedYuan(row.adjustment_amount) : "—"}
          </b>
        </span>
        <span>
          <span className="block text-[12px] text-muted-foreground">当前净额</span>
          <b className="font-mono">{formatYuan(row.net_amount)}</b>
        </span>
      </div>
    </article>
  );
}
