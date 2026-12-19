"use client";

import * as React from "react";

import { formatAmount } from "@/lib/finance/format";
import type { WorkbenchFinanceResponse } from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import { isZeroAmount, sumPayableSubset } from "@/lib/workbench-format";
import {
  Badge,
  CARD_CLASS,
  CARD_FOOT_CLASS,
  CARD_SUB_CLASS,
  CardTitle,
  FIRST_CELL_PAD_CLASS,
  FOOT_CELL_DENSE_CLASS,
  FOOT_GRID_2_CLASS,
  LAST_CELL_PAD_CLASS,
  Meter,
  MobileLabel,
  PersonCell,
  ROW_GRID_2_CLASS,
  ROW_TD_DENSE_CLASS,
  ROW_TH_DENSE_CLASS,
  SegmentedControl,
  TABLE_860_CLASS,
  TABLE_BODY_CLASS,
  TABLE_HEAD_CLASS,
  TABLE_SCROLL_CLASS,
  TableEmptyRow,
  TH_CLASS,
  TH_RIGHT_CLASS,
} from "@/components/custom/workbench/workbench-shared";

export function ReceivableTable({ finance }: { finance: WorkbenchFinanceResponse }) {
  const rows = finance.bank_receivables;
  const summary = finance.summary.receivable;

  return (
    <section className={cn(CARD_CLASS, "overflow-hidden")} aria-labelledby="receivable-title">
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-[18px] pb-[15px] max-[640px]:px-[18px]">
        <div>
          <CardTitle id="receivable-title" small="按签单机构（银行）">
            应收情况
          </CardTitle>
          <p className={CARD_SUB_CLASS}>
            公司端应收，按签单机构归集；未收 = 应收 − 已收。只统计所选月已放款财务订单。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Badge tone="grey">已放款口径</Badge>
          <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
            {rows.length} 家签单机构 · 单位：积分
          </span>
        </div>
      </div>
      <div className={TABLE_SCROLL_CLASS}>
        <table className={TABLE_860_CLASS}>
          <caption className="sr-only">应收情况</caption>
          <thead className={TABLE_HEAD_CLASS}>
            <tr>
              <th scope="col" className={cn(TH_CLASS, "w-[31%]", FIRST_CELL_PAD_CLASS)}>
                银行（签单机构）
              </th>
              <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[16%]")}>
                应收（积分）
              </th>
              <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[16%]")}>
                已收（积分）
              </th>
              <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[16%]")}>
                未收（积分）
              </th>
              <th scope="col" className={cn(TH_CLASS, "w-[21%]", LAST_CELL_PAD_CLASS)}>
                收款进度
              </th>
            </tr>
          </thead>
          <tbody className={TABLE_BODY_CLASS}>
            {rows.length === 0 ? (
              <TableEmptyRow colSpan={5} message="所选月份暂无已放款财务订单" />
            ) : (
              rows.map((row, index) => {
                const name = row.bank_name ?? row.institution_name;
                const meta = row.bank_name ? row.institution_name : "签单机构";
                return (
                  <tr
                    key={`${row.branch_id ?? "none"}-${row.institution_name}-${index}`}
                    className={ROW_GRID_2_CLASS}
                  >
                    <th scope="row" className={cn(ROW_TH_DENSE_CLASS, FIRST_CELL_PAD_CLASS)}>
                      <PersonCell name={name} meta={meta} />
                    </th>
                    <td className={cn(ROW_TD_DENSE_CLASS, "text-right")}>
                      <MobileLabel>应收（积分）</MobileLabel>
                      <span className="font-mono text-[14px] leading-5 font-semibold tabular-nums text-foreground">
                        {formatAmount(row.total)}
                      </span>
                    </td>
                    <td className={cn(ROW_TD_DENSE_CLASS, "text-right")}>
                      <MobileLabel>已收（积分）</MobileLabel>
                      <span className="font-mono text-[14px] leading-5 font-semibold tabular-nums text-foreground">
                        {formatAmount(row.paid)}
                      </span>
                    </td>
                    <td className={cn(ROW_TD_DENSE_CLASS, "text-right")}>
                      <MobileLabel>未收（积分）</MobileLabel>
                      <span className="font-mono text-[14px] leading-5 font-semibold tabular-nums text-primary-text">
                        {formatAmount(row.outstanding)}
                      </span>
                    </td>
                    <td className={cn(ROW_TD_DENSE_CLASS, LAST_CELL_PAD_CLASS)}>
                      <MobileLabel>收款进度</MobileLabel>
                      <div className="flex w-full min-w-0 items-center gap-2.5">
                        <Meter
                          className="min-w-[60px] flex-1"
                          value={Number(row.paid_pct)}
                          label={`${name} 收款进度 ${row.paid_pct}%`}
                        />
                        <span className="w-[42px] shrink-0 text-right font-mono text-[12px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground">
                          {row.paid_pct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot className={TABLE_BODY_CLASS}>
            <tr className={FOOT_GRID_2_CLASS}>
              <th
                scope="row"
                className={cn(FOOT_CELL_DENSE_CLASS, "max-[640px]:col-span-full", FIRST_CELL_PAD_CLASS)}
              >
                合计{" "}
                <span className="text-[12px] font-normal text-muted-foreground">
                  {rows.length} 家机构
                </span>
              </th>
              <td className={cn(FOOT_CELL_DENSE_CLASS, "text-right")}>
                <MobileLabel>应收（积分）</MobileLabel>
                <span className="font-mono tabular-nums">{formatAmount(summary.total)}</span>
              </td>
              <td className={cn(FOOT_CELL_DENSE_CLASS, "text-right")}>
                <MobileLabel>已收（积分）</MobileLabel>
                <span className="font-mono tabular-nums">{formatAmount(summary.paid)}</span>
              </td>
              <td className={cn(FOOT_CELL_DENSE_CLASS, "text-right")}>
                <MobileLabel>未收（积分）</MobileLabel>
                <span className="font-mono tabular-nums text-primary-text">
                  {formatAmount(summary.outstanding)}
                </span>
              </td>
              <td className={cn(FOOT_CELL_DENSE_CLASS, LAST_CELL_PAD_CLASS)}>
                <MobileLabel>收款进度</MobileLabel>
                <div className="flex w-full min-w-0 items-center gap-2.5">
                  <Meter
                    className="min-w-[60px] flex-1"
                    value={Number(summary.paid_pct)}
                    label={`应收合计收款进度 ${summary.paid_pct}%`}
                  />
                  <span className="w-[42px] shrink-0 text-right font-mono text-[12px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground">
                    {summary.paid_pct}%
                  </span>
                </div>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className={CARD_FOOT_CLASS}>
        应收按公司端政策快照计算：对公 + 对私 + 对公补贴 + 阶段政策 + 特别政策全部计入，与销售政策选对公/对私无关；单项整项结清，未收为未结项余额。
      </div>
    </section>
  );
}

type PayableFilter = "all" | "unpaid" | "advance";

export function PayableTable({ finance }: { finance: WorkbenchFinanceResponse }) {
  const [filter, setFilter] = React.useState<PayableFilter>("all");
  const rows = finance.employee_payables;
  const monthName = finance.is_current_month ? "本月" : "当月";
  const unpaidCount = rows.filter((row) => row.has_unpaid).length;
  const advanceCount = rows.filter((row) => row.has_advance_subsidy).length;
  const filtered =
    filter === "unpaid"
      ? rows.filter((row) => row.has_unpaid)
      : filter === "advance"
        ? rows.filter((row) => row.has_advance_subsidy)
        : rows;
  const subtotal = sumPayableSubset(filtered);
  const subtotalUnpaid = !isZeroAmount(subtotal.outstanding);

  return (
    <section className={cn(CARD_CLASS, "overflow-hidden")} aria-labelledby="payable-title">
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-[18px] pb-[15px] max-[640px]:px-[18px]">
        <div>
          <CardTitle id="payable-title" small="到个人">
            应付情况
          </CardTitle>
          <p className={CARD_SUB_CLASS}>
            按销售个人归集员工应付；未付 = 应付 − 已付。付款只冲减应付总额，不按政策项归集。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
            当前显示 {filtered.length} 人
          </span>
          <SegmentedControl<PayableFilter>
            ariaLabel="筛选应付个人"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "全部", count: rows.length },
              { value: "unpaid", label: "有未付", count: unpaidCount },
              { value: "advance", label: "含垫付", count: advanceCount },
            ]}
          />
        </div>
      </div>
      <div className={TABLE_SCROLL_CLASS}>
        <table className={TABLE_860_CLASS}>
          <caption className="sr-only">应付情况</caption>
          <thead className={TABLE_HEAD_CLASS}>
            <tr>
              <th scope="col" className={cn(TH_CLASS, "w-[28%]", FIRST_CELL_PAD_CLASS)}>
                个人（报单人）
              </th>
              <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[18%]")}>
                {monthName}应付（积分）
              </th>
              <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[16%]")}>
                已付（积分）
              </th>
              <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[16%]")}>
                未付（积分）
              </th>
              <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[22%]", LAST_CELL_PAD_CLASS)}>
                含垫付补贴（积分）
              </th>
            </tr>
          </thead>
          <tbody className={TABLE_BODY_CLASS}>
            {filtered.length === 0 ? (
              <TableEmptyRow colSpan={5} message="没有符合条件的员工" />
            ) : (
              filtered.map((row, index) => (
                <tr
                  key={`${row.employee_id ?? "none"}-${row.name}-${index}`}
                  className={ROW_GRID_2_CLASS}
                >
                  <th scope="row" className={cn(ROW_TH_DENSE_CLASS, FIRST_CELL_PAD_CLASS)}>
                    <PersonCell name={row.name} meta={row.group_name} />
                  </th>
                  <td className={cn(ROW_TD_DENSE_CLASS, "text-right")}>
                    <MobileLabel>{monthName}应付（积分）</MobileLabel>
                    <span className="font-mono text-[14px] leading-5 font-semibold tabular-nums text-foreground">
                      {formatAmount(row.total)}
                    </span>
                  </td>
                  <td className={cn(ROW_TD_DENSE_CLASS, "text-right")}>
                    <MobileLabel>已付（积分）</MobileLabel>
                    <span className="font-mono text-[14px] leading-5 font-semibold tabular-nums text-foreground">
                      {formatAmount(row.paid)}
                    </span>
                  </td>
                  <td className={cn(ROW_TD_DENSE_CLASS, "text-right")}>
                    <MobileLabel>未付（积分）</MobileLabel>
                    <span
                      className={cn(
                        "font-mono text-[14px] leading-5 font-semibold tabular-nums",
                        row.has_unpaid ? "text-primary-text" : "text-muted-foreground",
                      )}
                    >
                      {formatAmount(row.outstanding)}
                    </span>
                  </td>
                  <td className={cn(ROW_TD_DENSE_CLASS, "text-right", LAST_CELL_PAD_CLASS)}>
                    <MobileLabel>含垫付补贴（积分）</MobileLabel>
                    <div className="flex flex-col items-end gap-px whitespace-nowrap max-[640px]:items-start">
                      <span
                        className={cn(
                          "font-mono text-[14px] leading-5 font-semibold tabular-nums",
                          row.has_advance_subsidy ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {row.has_advance_subsidy ? formatAmount(row.advance_subsidy) : "—"}
                      </span>
                      <span className="text-[12px] leading-[17px] text-muted-foreground">
                        {row.has_advance_subsidy ? `${row.advance_order_count} 单` : "未标记"}
                      </span>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot className={TABLE_BODY_CLASS}>
            <tr className={FOOT_GRID_2_CLASS}>
              <th
                scope="row"
                className={cn(FOOT_CELL_DENSE_CLASS, "max-[640px]:col-span-full", FIRST_CELL_PAD_CLASS)}
              >
                本表小计{" "}
                <span className="text-[12px] font-normal text-muted-foreground">
                  当前显示 {filtered.length} 人
                </span>
              </th>
              <td className={cn(FOOT_CELL_DENSE_CLASS, "text-right")}>
                <MobileLabel>{monthName}应付（积分）</MobileLabel>
                <span className="font-mono tabular-nums">{formatAmount(subtotal.total)}</span>
              </td>
              <td className={cn(FOOT_CELL_DENSE_CLASS, "text-right")}>
                <MobileLabel>已付（积分）</MobileLabel>
                <span className="font-mono tabular-nums">{formatAmount(subtotal.paid)}</span>
              </td>
              <td className={cn(FOOT_CELL_DENSE_CLASS, "text-right")}>
                <MobileLabel>未付（积分）</MobileLabel>
                <span
                  className={cn(
                    "font-mono tabular-nums",
                    subtotalUnpaid ? "text-primary-text" : "text-muted-foreground",
                  )}
                >
                  {formatAmount(subtotal.outstanding)}
                </span>
              </td>
              <td className={cn(FOOT_CELL_DENSE_CLASS, "text-right", LAST_CELL_PAD_CLASS)}>
                <MobileLabel>含垫付补贴（积分）</MobileLabel>
                <span className="font-mono tabular-nums">{formatAmount(subtotal.advanceSubsidy)}</span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className={CARD_FOOT_CLASS}>
        员工应付 = 销售政策积分 + 已标记的垫付补贴（放款后按放款商贷额重算）；垫付补贴已含在本表应付中，不重复计入。员工付款只记应付/已付总额。
      </div>
    </section>
  );
}
