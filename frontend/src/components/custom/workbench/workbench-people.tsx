"use client";

import * as React from "react";
import { Lock, UsersRound } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { formatShortDate } from "@/lib/finance/format";
import type { WorkbenchPersonRow, WorkbenchSigningResponse } from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import {
  CARD_CLASS,
  CARD_FOOT_CLASS,
  CARD_SUB_CLASS,
  CardTitle,
  ErrorBlock,
  FIRST_CELL_PAD_CLASS,
  GROUP_TD_CLASS,
  GROUP_TH_CLASS,
  INFO_STRIP_CLASS,
  LAST_CELL_PAD_CLASS,
  PeriodBand,
  PersonCell,
  ROW_GRID_3_CLASS,
  ROW_TD_CLASS,
  ROW_TH_CLASS,
  ScopeBadge,
  SegmentedControl,
  StatCell,
  TABLE_740_CLASS,
  TABLE_BODY_CLASS,
  TABLE_HEAD_CLASS,
  TABLE_SCROLL_CLASS,
  TableEmptyRow,
  TH_CLASS,
  TH_RIGHT_CLASS,
  FOOT_CELL_CLASS,
  FOOT_GRID_3_CLASS,
} from "@/components/custom/workbench/workbench-shared";
import { LoadingRegion, PeriodBandSkeleton, TableSkeleton } from "@/components/custom/workbench/workbench-skeletons";

type PeopleViewProps = {
  signing: WorkbenchSigningResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onManageGroups: () => void;
};

type PeriodLabels = { day: string; week: string; month: string };

function PersonRow({
  row,
  meta,
  labels,
}: {
  row: WorkbenchPersonRow;
  meta: string;
  labels: PeriodLabels;
}) {
  return (
    <tr className={ROW_GRID_3_CLASS}>
      <th scope="row" className={cn(ROW_TH_CLASS, FIRST_CELL_PAD_CLASS)}>
        <PersonCell name={row.name} meta={meta} />
      </th>
      <td className={cn(ROW_TD_CLASS, "text-right")}>
        <StatCell stat={row.day} label={labels.day} />
      </td>
      <td className={cn(ROW_TD_CLASS, "text-right")}>
        <StatCell stat={row.week} label={labels.week} />
      </td>
      <td className={cn(ROW_TD_CLASS, "text-right", LAST_CELL_PAD_CLASS)}>
        <StatCell stat={row.month} label={labels.month} />
      </td>
    </tr>
  );
}

function PeopleTable({
  signing,
  grouped,
  labels,
  shortLabels,
}: {
  signing: WorkbenchSigningResponse;
  grouped: boolean;
  labels: PeriodLabels;
  shortLabels: PeriodLabels;
}) {
  const full = signing.scope === "full";
  const showGrouped = full && grouped;
  const allRows = signing.people.all;
  const groups = signing.people.groups;
  const monthName = signing.is_current_month ? "本月" : "当月";
  const peopleCount = allRows.length;
  const firstHeader = showGrouped
    ? "报单人"
    : full
      ? `报单人 · 按${monthName}金额降序`
      : "报单人";
  let numberedIndex = 0;

  return (
    <div className={TABLE_SCROLL_CLASS}>
      <table className={TABLE_740_CLASS}>
        <caption className="sr-only">报单人明细</caption>
        <thead className={TABLE_HEAD_CLASS}>
          <tr>
            <th scope="col" className={cn(TH_CLASS, "w-[28%]", FIRST_CELL_PAD_CLASS)}>
              {firstHeader}
            </th>
            <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[24%]")}>
              {labels.day}
            </th>
            <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[24%]")}>
              {labels.week}
            </th>
            <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[24%]", LAST_CELL_PAD_CLASS)}>
              {labels.month}
            </th>
          </tr>
        </thead>
        {showGrouped ? (
          groups.length === 0 ? (
            <tbody className={TABLE_BODY_CLASS}>
              <TableEmptyRow colSpan={4} message="所选月份暂无签单记录" />
            </tbody>
          ) : (
            groups.map((group) => {
              const order = group.is_ungrouped ? null : ++numberedIndex;
              return (
                <tbody key={group.id ?? "ungrouped"} className={TABLE_BODY_CLASS}>
                  <tr className={cn(ROW_GRID_3_CLASS, "max-[640px]:bg-surface-group")}>
                    <th scope="rowgroup" className={cn(GROUP_TH_CLASS, FIRST_CELL_PAD_CLASS)}>
                      <div className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="grid size-[26px] shrink-0 place-items-center rounded-[6px] border border-border bg-card font-mono text-[12px] font-semibold text-primary-text"
                        >
                          {order === null ? "未" : String(order).padStart(2, "0")}
                        </span>
                        <div className="min-w-0">
                          <span className="block text-[14px] leading-5 font-semibold break-words text-foreground">
                            {group.name}
                          </span>
                          <span className="mt-px block text-[12px] leading-[17px] font-medium text-muted-foreground">
                            {group.rows.length} 人 · 组内小计
                          </span>
                        </div>
                      </div>
                    </th>
                    <td className={cn(GROUP_TD_CLASS, "text-right")}>
                      <StatCell stat={group.totals.day} label={shortLabels.day} emphasis />
                    </td>
                    <td className={cn(GROUP_TD_CLASS, "text-right")}>
                      <StatCell stat={group.totals.week} label={shortLabels.week} emphasis />
                    </td>
                    <td className={cn(GROUP_TD_CLASS, "text-right", LAST_CELL_PAD_CLASS)}>
                      <StatCell stat={group.totals.month} label={shortLabels.month} emphasis />
                    </td>
                  </tr>
                  {group.rows.map((row) => (
                    <PersonRow
                      key={`${row.user_id ?? "virtual"}-${row.name}`}
                      row={row}
                      meta="报单人"
                      labels={shortLabels}
                    />
                  ))}
                </tbody>
              );
            })
          )
        ) : (
          <tbody className={TABLE_BODY_CLASS}>
            {allRows.length === 0 ? (
              <TableEmptyRow colSpan={4} message="所选月份暂无签单记录" />
            ) : (
              allRows.map((row) => (
                <PersonRow
                  key={`${row.user_id ?? "virtual"}-${row.name}`}
                  row={row}
                  meta={full ? row.group_name ?? "未分组" : "报单人"}
                  labels={shortLabels}
                />
              ))
            )}
          </tbody>
        )}
        <tfoot className={TABLE_BODY_CLASS}>
          <tr className={FOOT_GRID_3_CLASS}>
            <th scope="row" className={cn(FOOT_CELL_CLASS, "max-[640px]:col-span-full", FIRST_CELL_PAD_CLASS)}>
              合计{" "}
              <span className="text-[12px] font-normal text-muted-foreground">{peopleCount} 人</span>
            </th>
            <td className={cn(FOOT_CELL_CLASS, "text-right")}>
              <StatCell stat={signing.totals.day} label={shortLabels.day} />
            </td>
            <td className={cn(FOOT_CELL_CLASS, "text-right")}>
              <StatCell stat={signing.totals.week} label={shortLabels.week} />
            </td>
            <td className={cn(FOOT_CELL_CLASS, "text-right", LAST_CELL_PAD_CLASS)}>
              <StatCell stat={signing.totals.month} label={shortLabels.month} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function WorkbenchPeopleView({
  signing,
  loading,
  error,
  onRetry,
  onManageGroups,
}: PeopleViewProps) {
  const [grouped, setGrouped] = React.useState(true);

  if (loading) {
    return (
      <LoadingRegion label="个人签单加载中">
        <PeriodBandSkeleton />
        <TableSkeleton columns={4} rows={6} />
      </LoadingRegion>
    );
  }

  if (error || !signing) {
    return (
      <ErrorBlock
        title="签单数据加载失败"
        message={error ?? "签单数据加载失败，请稍后重试。"}
        onRetry={onRetry}
      />
    );
  }

  const full = signing.scope === "full";
  const current = signing.is_current_month;
  const dayName = current ? "今日" : "当日";
  const weekName = current ? "本周" : "当周";
  const monthName = current ? "本月" : "当月";
  const labels: PeriodLabels = {
    day: `${dayName} · ${formatShortDate(signing.periods.day.start)}`,
    week: `${weekName}累计 · ${formatShortDate(signing.periods.week.start)} 至 ${formatShortDate(signing.periods.week.end)}`,
    month: `${monthName}累计 · ${formatShortDate(signing.periods.month.start)} 至 ${formatShortDate(signing.periods.month.end)}`,
  };
  const shortLabels: PeriodLabels = {
    day: dayName,
    week: `${weekName}累计`,
    month: `${monthName}累计`,
  };
  const groupCount = signing.people.groups.filter(
    (group) => !group.is_ungrouped && group.rows.length > 0,
  ).length;

  return (
    <div className="flex flex-col gap-[18px]">
      <PeriodBand signing={signing} />
      {full ? (
        <div className={INFO_STRIP_CLASS}>
          <ScopeBadge>仅工作台</ScopeBadge>
          <div>
            <b className="font-semibold text-foreground">报单人分组</b>
            只用于工作台的展示与筛选，不改变按揭订单的归属、销售人分配与绩效佣金归属；离开工作台不展示分组。
          </div>
        </div>
      ) : (
        <div className={INFO_STRIP_CLASS}>
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary-text" />
          <div>
            <b className="font-semibold text-foreground">仅展示本人签单</b>
            ；报单人分组仅在具备全量签单权限时展示。
          </div>
        </div>
      )}
      <section className={cn(CARD_CLASS, "overflow-hidden")} aria-labelledby="people-table-title">
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-[18px] pb-[15px] max-[640px]:px-[18px]">
          <div>
            <CardTitle
              id="people-table-title"
              small={
                full
                  ? "按签单日期归集 · 金额为签单商贷额"
                  : "仅展示本人签单；报单人分组仅在具备全量签单权限时展示"
              }
            >
              报单人明细
            </CardTitle>
            <p className={CARD_SUB_CLASS}>
              {dayName}、{weekName}累计与{monthName}累计同时展示；金额单位：万元。
            </p>
          </div>
          {full ? (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
                {signing.people.all.length} 人 · {groupCount} 个报单人分组
              </span>
              <SegmentedControl<"grouped" | "flat">
                ariaLabel="切换展示方式"
                value={grouped ? "grouped" : "flat"}
                options={[
                  { value: "grouped", label: "按分组" },
                  { value: "flat", label: "全部人员" },
                ]}
                onChange={(next) => setGrouped(next === "grouped")}
              />
              {signing.can_manage_groups ? (
                <ActionButton variant="secondary" size="sm" onClick={onManageGroups}>
                  <UsersRound aria-hidden="true" className="size-3.5" />
                  管理分组
                </ActionButton>
              ) : null}
            </div>
          ) : null}
        </div>
        <PeopleTable
          signing={signing}
          grouped={grouped}
          labels={labels}
          shortLabels={shortLabels}
        />
        <div className={CARD_FOOT_CLASS}>
          签单量按签单日期归入「{dayName} / {weekName}累计 / {monthName}累计」；周为周一至统计日，月为自然月。报单人分组不向按揭订单、财务订单与绩效佣金延伸。
        </div>
      </section>
    </div>
  );
}
