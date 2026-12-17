"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock3, CreditCard, Download, TriangleAlert, Users } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import {
  FinanceFooterNote,
  FinanceKpiCard,
  FinanceMeter,
  FinancePageHeader,
} from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import type { FinanceEmployeeSettlementsResponse } from "@/lib/api/finance";
import { formatAmount, formatShortDate, toAmountNumber } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import { EmployeeSettlementDetail } from "./employee-settlement-detail";
import {
  AMOUNT_CLASS,
  CollapsedHint,
  EXPORT_PENDING_MESSAGE,
  GroupDueHint,
  INLINE_LINK_CLASS,
  KPI_GRID_CLASS,
  KpiStrong,
  KpiSub,
  NUM_CLASS,
  ROW_ACTION_CLASS,
  SUMMARY_TABLE_CLASS,
  SUMMARY_TABLE_WRAP_CLASS,
  SUMMARY_TBODY_CLASS,
  SUMMARY_TD_CLASS,
  SUMMARY_TFOOT_TD_CLASS,
  SUMMARY_TH_CLASS,
  SummaryPanel,
} from "./settlements-shared";

type Props = {
  data: FinanceEmployeeSettlementsResponse | null;
  failed: boolean;
};

const EMPLOYEE_DETAIL_PANEL_ID = "employee-detail-panel";

export function EmployeeSettlementsClient({ data, failed }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  // undefined = 尚未手动选择（有数据时默认第一行）；null = 已收起明细。
  const [selectedIndex, setSelectedIndex] = React.useState<number | null | undefined>(undefined);

  const handleExportPending = React.useCallback(() => {
    toast({ title: EXPORT_PENDING_MESSAGE });
  }, [toast]);

  const header = (
    <FinancePageHeader
      eyebrow="财务与绩效 · 对员工端汇总"
      title="员工结算"
      badge="按员工汇总"
      description="把每张财务订单的员工应付（销售政策 + 已标记垫付补贴）、已付与未付，按销售员工自动归集。付款只记订单应付/已付总额，不按政策项分配；登记在对应财务订单详情内完成。"
      actions={
        <ActionButton variant="secondary" onClick={handleExportPending}>
          <Download aria-hidden="true" />
          导出员工汇总
        </ActionButton>
      }
    />
  );

  if (failed || !data) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <section className="rounded-[12px] border border-border bg-card shadow-subtle">
          <ErrorState
            title="员工结算加载失败"
            description="暂时无法获取员工应付与付款汇总，请稍后重试。"
            onRetry={() => router.refresh()}
          />
        </section>
      </div>
    );
  }

  const { stats, groups } = data;
  const activeIndex =
    selectedIndex === undefined ? (groups.length > 0 ? 0 : null) : selectedIndex;
  const selected = activeIndex !== null ? (groups[activeIndex] ?? null) : null;

  const toggle = (index: number) => {
    setSelectedIndex(activeIndex === index ? null : index);
  };

  const handleRowClick = (event: React.MouseEvent<HTMLTableRowElement>, index: number) => {
    // 行内按钮/链接自行处理，避免一次点击切换两次。
    if ((event.target as HTMLElement).closest("button, a, input, select, textarea")) return;
    toggle(index);
  };

  const hasOverdue = stats.overdue_employee_count > 0 || stats.overdue_order_count > 0;

  return (
    <div className="flex flex-col gap-5">
      {header}

      <section className={KPI_GRID_CLASS} aria-label="员工应付概览">
        <FinanceKpiCard
          label="对员工应付 · 已确定"
          value={formatAmount(stats.payable_total)}
          unit="积分"
          icon={<Users aria-hidden="true" />}
          tone="red"
          footer={
            <>
              <FinanceMeter value={stats.paid_pct} label="已付占比（员工）" />
              <KpiSub>
                <KpiStrong>{stats.employee_count} 位员工</KpiStrong> ·{" "}
                {stats.disbursed_order_count} 张已放款订单 · 已付 {stats.paid_pct}%
              </KpiSub>
            </>
          }
        />
        <FinanceKpiCard
          label="已付"
          value={formatAmount(stats.payable_paid)}
          unit="积分"
          icon={<CreditCard aria-hidden="true" />}
          footer={
            <KpiSub>
              <KpiStrong>{stats.payment_count} 笔</KpiStrong>付款记录 · 只冲减应付总额 · 附件选填
            </KpiSub>
          }
        />
        <FinanceKpiCard
          label="未付余额"
          value={formatAmount(stats.payable_out)}
          unit="积分"
          valueTone="red"
          icon={<Clock3 aria-hidden="true" />}
          tone="amber"
          footer={
            <KpiSub>
              <KpiStrong>{stats.employees_with_out} 位员工</KpiStrong> 有未付 · 共{" "}
              <KpiStrong>{stats.unpaid_order_count} 笔</KpiStrong> 订单
            </KpiSub>
          }
        />
        <FinanceKpiCard
          label="逾期未付"
          value={formatAmount(stats.overdue_amount)}
          unit="积分"
          valueTone="red"
          icon={<TriangleAlert aria-hidden="true" />}
          tone="red"
          footer={
            <>
              {hasOverdue ? (
                <KpiSub>
                  <KpiStrong>{stats.overdue_employee_count} 位员工</KpiStrong> ·{" "}
                  {stats.overdue_order_count} 笔订单 · 最早到期{" "}
                  {formatShortDate(stats.overdue_earliest_due)}
                </KpiSub>
              ) : (
                <KpiSub>暂无逾期</KpiSub>
              )}
              <Link href="/finance/reminders" className={INLINE_LINK_CLASS}>
                查看到期提醒
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </>
          }
        />
      </section>

      <SummaryPanel
        titleId="employee-summary-title"
        title="员工应付汇总"
        subtitle="按未付余额从高到低排序 · 积分来自各财务订单 · 单位：积分（1 元 = 1 积分）"
        hint={groups.length > 0 ? "选择一名员工，查看其名下订单与付款记录" : undefined}
      >
        {groups.length === 0 ? (
          <EmptyState
            className="pb-6"
            title="暂无员工应付汇总"
            description="还没有财务订单。签单确认后按销售员工归集，放款后计入应付与付款记录。"
          />
        ) : (
          <div className={SUMMARY_TABLE_WRAP_CLASS}>
            <table className={SUMMARY_TABLE_CLASS} aria-label="员工应付汇总">
              <colgroup>
                <col className="w-[21%]" />
                <col className="w-[13%]" />
                <col className="w-[14%]" />
                <col className="w-[13%]" />
                <col className="w-[15%]" />
                <col className="w-[15%]" />
                <col className="w-[9%]" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={SUMMARY_TH_CLASS}>
                    员工
                  </th>
                  <th scope="col" className={SUMMARY_TH_CLASS}>
                    订单
                  </th>
                  <th scope="col" className={cn(SUMMARY_TH_CLASS, "text-right")}>
                    应付合计
                  </th>
                  <th scope="col" className={cn(SUMMARY_TH_CLASS, "text-right")}>
                    已付
                  </th>
                  <th scope="col" className={cn(SUMMARY_TH_CLASS, "text-right")}>
                    未付余额
                  </th>
                  <th scope="col" className={SUMMARY_TH_CLASS}>
                    到期提醒
                  </th>
                  <th scope="col" className={cn(SUMMARY_TH_CLASS, "text-right")}>
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className={SUMMARY_TBODY_CLASS}>
                {groups.map((group, index) => {
                  const isSelected = activeIndex === index;
                  const owe = toAmountNumber(group.payable_out);
                  // 048 §4.5 设计稿规则：无待放款且未付=0 时主文案为「已全部付清」（后端 due_main 统一为「无逾期」）。
                  const allPaid =
                    group.due_state === "none" && group.pending_order_count === 0 && owe === 0;
                  return (
                    <tr
                      key={`${group.employee_key}-${index}`}
                      onClick={(event) => handleRowClick(event, index)}
                      className={cn(
                        "cursor-pointer transition-colors",
                        isSelected
                          ? "bg-primary-soft hover:bg-primary-soft-strong"
                          : "hover:bg-surface-hover",
                      )}
                    >
                      <td className={SUMMARY_TD_CLASS}>
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="grid size-7 shrink-0 place-items-center rounded-full border border-primary-border bg-primary-soft text-[12px] leading-4 font-bold text-primary-text"
                          >
                            {group.initial || "—"}
                          </span>
                          <div className="flex min-w-0 flex-col gap-[3px]">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                toggle(index);
                              }}
                              aria-expanded={isSelected}
                              aria-controls={EMPLOYEE_DETAIL_PANEL_ID}
                              aria-label={`${isSelected ? "收起" : "查看"} ${group.employee_name} 明细`}
                              className="w-fit max-w-full rounded-[4px] text-left text-[14px] leading-5 font-semibold text-foreground hover:text-primary-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                            >
                              {group.employee_name}
                            </button>
                            <span className="text-[12px] leading-[17px] text-muted-foreground">
                              销售
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className={SUMMARY_TD_CLASS}>
                        <div className="flex flex-col gap-[3px]">
                          <span className={NUM_CLASS}>
                            {group.disbursed_order_count} 张已放款
                          </span>
                          {group.pending_order_count > 0 ? (
                            <span className="text-[12px] leading-[17px] text-muted-foreground">
                              另 {group.pending_order_count} 张待放款
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className={cn(SUMMARY_TD_CLASS, "text-right")}>
                        <span className={AMOUNT_CLASS}>
                          {formatAmount(group.payable_total)} 积分
                        </span>
                      </td>
                      <td className={cn(SUMMARY_TD_CLASS, "text-right")}>
                        <span className={NUM_CLASS}>{formatAmount(group.payable_paid)} 积分</span>
                      </td>
                      <td className={cn(SUMMARY_TD_CLASS, "text-right")}>
                        <span className={cn(AMOUNT_CLASS, owe > 0 && "text-primary-text")}>
                          {formatAmount(group.payable_out)} 积分
                        </span>
                      </td>
                      <td className={SUMMARY_TD_CLASS}>
                        <GroupDueHint
                          dueState={group.due_state}
                          main={allPaid ? "已全部付清" : group.due_main}
                          sub={group.due_sub}
                        />
                      </td>
                      <td className={cn(SUMMARY_TD_CLASS, "text-right")}>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            toggle(index);
                          }}
                          aria-expanded={isSelected}
                          aria-controls={EMPLOYEE_DETAIL_PANEL_ID}
                          aria-label={`${isSelected ? "收起" : "查看"} ${group.employee_name} 明细`}
                          className={ROW_ACTION_CLASS}
                        >
                          {isSelected ? "收起明细" : "查看明细"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className={cn(SUMMARY_TFOOT_TD_CLASS, "font-bold")}>
                    合计{" "}
                    <span className="text-[12px] leading-[17px] font-normal text-muted-foreground">
                      · {stats.employee_count} 位员工
                    </span>
                  </td>
                  <td className={SUMMARY_TFOOT_TD_CLASS}>
                    <span className={NUM_CLASS}>{stats.disbursed_order_count} 张</span>
                  </td>
                  <td className={cn(SUMMARY_TFOOT_TD_CLASS, "text-right")}>
                    <span className={AMOUNT_CLASS}>
                      {formatAmount(stats.payable_total)} 积分
                    </span>
                  </td>
                  <td className={cn(SUMMARY_TFOOT_TD_CLASS, "text-right")}>
                    <span className={NUM_CLASS}>{formatAmount(stats.payable_paid)} 积分</span>
                  </td>
                  <td className={cn(SUMMARY_TFOOT_TD_CLASS, "text-right")}>
                    <span
                      className={cn(
                        AMOUNT_CLASS,
                        toAmountNumber(stats.payable_out) > 0 && "text-primary-text",
                      )}
                    >
                      {formatAmount(stats.payable_out)} 积分
                    </span>
                  </td>
                  <td className={SUMMARY_TFOOT_TD_CLASS}>
                    {stats.overdue_employee_count > 0 ? (
                      <span className="flex items-center gap-[5px] text-[12px] leading-[18px] font-semibold whitespace-nowrap text-danger-deep">
                        <span
                          aria-hidden="true"
                          className="size-[5px] shrink-0 rounded-full bg-current"
                        />
                        {stats.overdue_employee_count} 位员工有逾期
                      </span>
                    ) : (
                      <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
                        无逾期
                      </span>
                    )}
                  </td>
                  <td className={SUMMARY_TFOOT_TD_CLASS} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </SummaryPanel>

      {groups.length > 0 ? (
        <div id={EMPLOYEE_DETAIL_PANEL_ID}>
          {selected ? (
            <EmployeeSettlementDetail group={selected} />
          ) : (
            <CollapsedHint>
              已收起明细。点击上表任意一行的「查看明细」，或直接点击员工行，查看该员工名下的订单应付与付款记录。
            </CollapsedHint>
          )}
        </div>
      ) : null}

      <FinanceFooterNote>
        汇总口径：本页应付、已付、未付与付款记录均以积分计（1 元 = 1 积分，数值不变）。应付 =
        各财务订单签单预估按放款商贷额重算的销售政策合计（对公/对私二选一 + 阶段 + 特别，不含对公补贴）+
        财务标记垫付后的垫付补贴（放款商贷额×0.3‰，可配置）；已付 =
        各订单内登记的员工付款累计；未付余额 = 应付 − 已付。员工付款只记总额、不按政策项分配；到期提醒按放款日后垫付/非垫付全局天数起算。
      </FinanceFooterNote>
    </div>
  );
}
