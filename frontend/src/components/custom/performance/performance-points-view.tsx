"use client";

import * as React from "react";

import { EmptyState } from "@/components/custom/empty-state";
import {
  FinanceSelect,
  FINANCE_CARD_CLASS,
  FINANCE_TABLE_CLASS,
  FINANCE_TD_CLASS,
  FINANCE_TH_CLASS,
} from "@/components/custom/finance/finance-ui";
import type { PerformanceOverview } from "@/lib/api/performance";
import { cn } from "@/lib/utils";

import {
  employeeOptions,
  formatSignedYuan,
  formatWan,
  formatYuan,
  isZeroMoney,
} from "./performance-shared";
import {
  CardSub,
  CardTitle,
  DataCard,
  LinkButton,
  PerformanceNotice,
  RoleChip,
} from "./performance-ui";

export function PerformancePointsView({
  data,
  employeeFilter,
  onEmployeeChange,
  onDrillPending,
  onDrillHistory,
  onOpenDebt,
}: {
  data: PerformanceOverview;
  employeeFilter: string;
  onEmployeeChange: (value: string) => void;
  onDrillPending: (personId: number, month: string) => void;
  onDrillHistory: (personId: number, month: string) => void;
  onOpenDebt: (personId: number) => void;
}) {
  const employeeSelectOptions = employeeOptions(
    data.employee_options.map((item) => ({
      value: item.value,
      label: `${item.label} · ${item.roles.join("、")}`,
    })),
  );
  const rows =
    employeeFilter === "all"
      ? data.rows
      : data.rows.filter((row) => String(row.person_id) === employeeFilter);
  const empty = rows.length === 0;
  const filteredByEmployee = employeeFilter !== "all";
  const k = data.kpis;
  const highlights = data.rule_highlights;
  const ruleCards: { title: string; text: string }[] = highlights
    ? [
        {
          title: "跟单 · 按单规则",
          text: `签单商贷 ≤ ${formatWan(highlights.follower_threshold_amount)}：固定 ${formatYuan(highlights.follower_fixed_amount)}/单；超过：金额 × 万${highlights.follower_over_rate}。登记了接待人时从跟单佣金扣 ${formatYuan(highlights.receptionist_amount)} 转给接待人，无接待人不扣。`,
        },
        {
          title: "接待 · 按单定额",
          text: `只有订单登记了接待人才产生：每单 ${formatYuan(highlights.receptionist_amount)}，来自跟单佣金里扣出的同额。`,
        },
        {
          title: "管理 · 全公司月签单",
          text: `管理人不按个人点数：全公司当月签单商贷合计 × 万${highlights.manager_rate}；同一签单月只有一名管理人，换人只影响以后签单月。`,
        },
      ]
    : [
        { title: "跟单 · 按单规则", text: "尚未设置核算规则。" },
        { title: "接待 · 按单定额", text: "尚未设置核算规则。" },
        { title: "管理 · 全公司月签单", text: "尚未设置核算规则。" },
      ];

  return (
    <div className="flex flex-col gap-[18px]">
      <section
        aria-label="绩效佣金概览"
        className="grid grid-cols-1 gap-[14px] sm:grid-cols-2 min-[1181px]:grid-cols-4!"
      >
        <Kpi
          label="待结算佣金"
          tag="对公已结清 · 待汇总结算"
          value={formatYuan(k.pending_amount)}
          hint={`${k.pending_order_count} 笔订单 · ${k.pending_entry_count} 条员工应计`}
          red
        />
        <Kpi
          label="已发放佣金"
          tag="已汇总结算"
          value={formatYuan(k.paid_amount)}
          hint={`${k.settle_count} 次汇总结算记录`}
        />
        <Kpi
          label="待扣回调"
          tag="订单取消后重算"
          value={formatYuan(k.debt_amount)}
          hint={k.adjust_count ? `${k.adjust_count} 条调整已记入` : "目前没有待扣回调"}
          red={!isZeroMoney(k.debt_amount)}
        />
        <Kpi
          label="还没完成对公结算的订单"
          tag="不进入待结算"
          value={`${k.unreceived_order_count} 笔`}
          hint="仍计入签单月点数，取消会影响点数"
        />
      </section>

      <PerformanceNotice title="先看“签单月点数”，再看“按单待结 / 已结”。">
        点数属于签单月，不属于回款月或发放月：同一名销售同一个月只用一个点数；同月所有订单都用这个点数。银行回款批可能同时含不同签单月订单；佣金仍逐单结算，不按月打包。
      </PerformanceNotice>

      <DataCard className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
          <div className="min-w-0">
            <CardTitle small="签单月口径">销售员工 · 月度点数与结算进度</CardTitle>
            <CardSub>
              “月度签单金额”是该销售按贡献比例分摊后的签单商贷累计；达到哪档，当月全部金额统一乘该档点数。
            </CardSub>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
            员工
            <FinanceSelect
              value={employeeFilter}
              onChange={onEmployeeChange}
              options={employeeSelectOptions}
              ariaLabel="按员工筛选月度点数"
              className="w-[200px]"
            />
          </label>
        </div>
        {empty ? (
          <EmptyState
            title={
              filteredByEmployee ? "当前筛选下没有销售月度点数" : "还没有可核算的销售月度点数"
            }
            description={
              filteredByEmployee
                ? "销售点数只看销售员工；把员工切回“全部人员”或选择一名销售。"
                : "请先在“规则与口径”设置核算规则并完成签单；之后这里会按销售员工展示每个签单月的点数与结算进度。"
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto min-[641px]:block">
              <table
                className={cn(FINANCE_TABLE_CLASS, "min-w-[1120px]")}
                aria-label="销售员工月度点数"
              >
                <colgroup>
                  <col className="w-[14%]" />
                  <col className="w-[10%]" />
                  <col className="w-[16%]" />
                  <col className="w-[15%]" />
                  <col className="w-[8%]" />
                  <col className="w-[13%]" />
                  <col className="w-[13%]" />
                  <col className="w-[11%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={FINANCE_TH_CLASS}>销售员工</th>
                    <th scope="col" className={FINANCE_TH_CLASS}>签单月</th>
                    <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>月度签单金额</th>
                    <th scope="col" className={FINANCE_TH_CLASS}>月度点数</th>
                    <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>有效订单</th>
                    <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>待结算</th>
                    <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>已结算</th>
                    <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>调整</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${row.person_id}-${row.month}`} className="hover:bg-surface-hover">
                      <td className={cn(FINANCE_TD_CLASS, "pl-5")}>
                        <div className="flex flex-col items-start gap-1">
                          <span className="font-semibold">{row.person_name}</span>
                          <RoleChip role="sales" label="销售" />
                        </div>
                      </td>
                      <td className={cn(FINANCE_TD_CLASS, "font-semibold")}>{row.month_label}</td>
                      <td className={cn(FINANCE_TD_CLASS, "text-right font-mono font-semibold tabular-nums")}>
                        {formatWan(row.base_amount)}
                      </td>
                      <td className={FINANCE_TD_CLASS}>
                        <b className="block font-mono text-[18px] leading-6 font-semibold text-primary-text">
                          {row.point_label}
                        </b>
                        <span className="mt-0.5 block text-[12px] leading-[17px] text-muted-foreground">
                          {row.point_note}
                        </span>
                      </td>
                      <td className={cn(FINANCE_TD_CLASS, "text-right tabular-nums")}>
                        {row.order_count} 笔
                      </td>
                      <td className={cn(FINANCE_TD_CLASS, "text-right")}>
                        <LinkButton
                          onClick={() => onDrillPending(row.person_id, row.month)}
                          ariaLabel={`${row.person_name} ${row.month_label} 待结算`}
                        >
                          {row.pending_order_count} 笔 · {formatYuan(row.pending_amount)}
                        </LinkButton>
                      </td>
                      <td className={cn(FINANCE_TD_CLASS, "text-right")}>
                        <LinkButton
                          onClick={() => onDrillHistory(row.person_id, row.month)}
                          ariaLabel={`${row.person_name} ${row.month_label} 已结算`}
                        >
                          {row.settled_order_count} 笔 · {formatYuan(row.original_settled_amount)}
                        </LinkButton>
                      </td>
                      <td className={cn(FINANCE_TD_CLASS, "pr-5 text-right")}>
                        {row.has_adjustment ? (
                          <>
                            <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-pill-amber px-2 text-[12px] font-semibold text-pill-amber-ink">
                              <span aria-hidden="true" className="size-[5px] rounded-full bg-current" />
                              有回调
                            </span>
                            <div>
                              <LinkButton
                                onClick={() => onOpenDebt(row.person_id)}
                                ariaLabel={`查看 ${row.person_name} 原待扣明细`}
                              >
                                {formatSignedYuan(row.adjustment_amount)}
                              </LinkButton>
                            </div>
                          </>
                        ) : (
                          <span className="text-[12px] text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 p-4 min-[641px]:hidden">
              {rows.map((row) => (
                <article
                  key={`${row.person_id}-${row.month}-mobile`}
                  className="rounded-[10px] border border-border bg-card p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      <b>{row.person_name}</b>
                      <RoleChip role="sales" label="销售" className="self-start" />
                    </div>
                    <span className="text-[13px] font-semibold">{row.month_label}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-[13px]">
                    <MobileMetric label="月度签单金额" value={formatWan(row.base_amount)} />
                    <MobileMetric label="月度点数" value={row.point_label} accent />
                    <MobileMetric label="有效订单" value={`${row.order_count} 笔`} />
                    <MobileMetric
                      label="调整"
                      value={row.has_adjustment ? formatSignedYuan(row.adjustment_amount) : "—"}
                    />
                  </div>
                  <p className="mt-2 mb-0 text-[12px] leading-[18px] text-muted-foreground">
                    {row.point_note}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-divider-soft pt-3 text-[13px]">
                    <LinkButton onClick={() => onDrillPending(row.person_id, row.month)}>
                      待结算 {row.pending_order_count} 笔 · {formatYuan(row.pending_amount)}
                    </LinkButton>
                    <LinkButton onClick={() => onDrillHistory(row.person_id, row.month)}>
                      已结算 {row.settled_order_count} 笔 · {formatYuan(row.original_settled_amount)}
                    </LinkButton>
                    {row.has_adjustment ? (
                      <LinkButton onClick={() => onOpenDebt(row.person_id)}>有回调 · 查看待扣</LinkButton>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
            <p className="m-0 border-t border-divider-soft px-4 py-3 text-[12px] leading-[18px] text-muted-foreground">
              “待结算”是对公积分应收已结清、业务确认已解锁计佣且尚未汇总结算的订单；“已结算”保留原始结算，“调整”是按当前有效目标重算形成的回调，仅抵扣后续正向佣金，不改历史。
            </p>
          </>
        )}
      </DataCard>

      <section
        aria-label="跟单、接待、管理规则速览"
        className="grid grid-cols-1 gap-[14px] min-[1181px]:grid-cols-3"
      >
        {ruleCards.map((card) => (
          <div key={card.title} className={cn(FINANCE_CARD_CLASS, "px-5 py-[18px]")}>
            <h2 className="m-0 text-[16px] leading-6 font-semibold text-foreground">{card.title}</h2>
            <p className="mt-1.5 mb-0 text-[13px] leading-[19px] text-muted-foreground">{card.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

function Kpi({
  label,
  tag,
  value,
  hint,
  red,
}: {
  label: string;
  tag: string;
  value: string;
  hint: string;
  red?: boolean;
}) {
  return (
    <article className={cn(FINANCE_CARD_CLASS, "flex min-w-0 flex-col gap-2 px-5 pt-[18px] pb-4")}>
      <div className="flex items-center justify-between gap-2 text-[13px] leading-[18px] font-medium text-muted-foreground">
        <span>{label}</span>
        <span className="text-right text-[12px] font-normal">{tag}</span>
      </div>
      <div
        className={cn(
          "text-[28px] leading-9 font-bold tracking-[-0.02em] whitespace-nowrap tabular-nums sm:text-[32px] sm:leading-10",
          red ? "text-primary-text" : "text-foreground",
        )}
      >
        {value}
      </div>
      <div className="mt-auto text-[12px] leading-[18px] text-muted-foreground">{hint}</div>
    </article>
  );
}

function MobileMetric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div>
      <span className="block text-[12px] leading-[17px] text-muted-foreground">{label}</span>
      <b className={cn("mt-0.5 block text-[13px]", accent && "text-primary-text")}>{value}</b>
    </div>
  );
}
