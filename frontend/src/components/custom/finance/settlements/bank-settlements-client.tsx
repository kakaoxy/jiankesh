"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock3, Download, FileText, Landmark, ReceiptText, Upload } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import {
  FinanceFooterNote,
  FinanceKpiCard,
  FinanceMeter,
  FinancePageHeader,
} from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import type { FinanceBankSettlementsResponse } from "@/lib/api/finance";
import { formatAmount, toAmountNumber } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import { BankSettlementDetail } from "./bank-settlement-detail";
import {
  AMOUNT_CLASS,
  CollapsedHint,
  EXPORT_PENDING_MESSAGE,
  GroupDueHint,
  KPI_GRID_CLASS,
  KpiStrong,
  KpiSub,
  NUM_CLASS,
  PRIMARY_ACTION_LINK_CLASS,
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
  data: FinanceBankSettlementsResponse | null;
  failed: boolean;
};

const BANK_DETAIL_PANEL_ID = "bank-detail-panel";

export function BankSettlementsClient({ data, failed }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  // undefined = 尚未手动选择（有数据时默认第一行）；null = 已收起明细。
  const [selectedIndex, setSelectedIndex] = React.useState<number | null | undefined>(undefined);

  const handleExportPending = React.useCallback(() => {
    toast({ title: EXPORT_PENDING_MESSAGE });
  }, [toast]);

  const header = (
    <FinancePageHeader
      eyebrow="财务与绩效 · 对银行端汇总"
      title="银行结算"
      badge="按机构汇总"
      description="把每张财务订单的应收与到账，按签单机构自动归集。银行回款以对账表批量导入为主：在「回款导入」按签单机构 + 主贷人姓名匹配、逐项确认结算项后入账；单笔补录在订单详情完成。本页用于看清每家机构还欠多少、最近到账来自哪几张订单。"
      actions={
        <>
          <Link href="/finance/imports" className={PRIMARY_ACTION_LINK_CLASS}>
            <Upload aria-hidden="true" />
            导入银行回款
          </Link>
          <ActionButton variant="secondary" onClick={handleExportPending}>
            <Download aria-hidden="true" />
            导出机构对账单
          </ActionButton>
        </>
      }
    />
  );

  if (failed || !data) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <section className="rounded-[12px] border border-border bg-card shadow-subtle">
          <ErrorState
            title="银行结算加载失败"
            description="暂时无法获取机构应收与到账汇总，请稍后重试。"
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

  return (
    <div className="flex flex-col gap-5">
      {header}

      <section className={KPI_GRID_CLASS} aria-label="银行应收概览">
        <FinanceKpiCard
          label="对银行应收 · 已确定"
          value={formatAmount(stats.receivable_total)}
          unit="积分"
          icon={<Landmark aria-hidden="true" />}
          tone="blue"
          footer={
            <KpiSub>
              <KpiStrong>{stats.institution_count} 家机构</KpiStrong> ·{" "}
              {stats.disbursed_order_count} 张已放款订单
            </KpiSub>
          }
        />
        <FinanceKpiCard
          label="已收"
          value={formatAmount(stats.receivable_paid)}
          unit="积分"
          icon={<ReceiptText aria-hidden="true" />}
          footer={
            <>
              <FinanceMeter value={stats.paid_pct} label="已收占比（银行）" />
              <KpiSub>
                已收占比 <KpiStrong>{stats.paid_pct}%</KpiStrong> · 来自 {stats.receipt_count} 笔到账
              </KpiSub>
            </>
          }
        />
        <FinanceKpiCard
          label="待收余额"
          value={formatAmount(stats.receivable_out)}
          unit="积分"
          valueTone="red"
          icon={<Clock3 aria-hidden="true" />}
          tone="red"
          footer={
            <KpiSub>
              <KpiStrong>{stats.institutions_with_out} 家机构</KpiStrong> 有未结 ·{" "}
              <KpiStrong>{stats.overdue_institution_count} 家</KpiStrong> 已逾期
            </KpiSub>
          }
        />
        <FinanceKpiCard
          label="待放款预估"
          value={formatAmount(stats.pending_receivable_total)}
          unit="积分"
          icon={<FileText aria-hidden="true" />}
          footer={
            <KpiSub>
              <KpiStrong>{stats.pending_count} 张</KpiStrong> 订单未放款 · 不计入应收合计
            </KpiSub>
          }
        />
      </section>

      <SummaryPanel
        titleId="bank-summary-title"
        title="机构应收汇总"
        subtitle="按待收余额从高到低排序 · 积分来自各财务订单 · 单位：积分（1 元 = 1 积分）"
        hint={groups.length > 0 ? "选择一家机构，查看它名下的订单与到账记录" : undefined}
      >
        {groups.length === 0 ? (
          <EmptyState
            className="pb-6"
            title="暂无机构应收汇总"
            description="还没有财务订单。签单确认后按签单机构归集，放款后计入应收与到账记录。"
          />
        ) : (
          <div className={SUMMARY_TABLE_WRAP_CLASS}>
            <table className={SUMMARY_TABLE_CLASS} aria-label="机构应收汇总">
              <colgroup>
                <col className="w-[32%]" />
                <col className="w-[14%]" />
                <col className="w-[14%]" />
                <col className="w-[15%]" />
                <col className="w-[16%]" />
                <col className="w-[9%]" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={SUMMARY_TH_CLASS}>
                    签单机构
                  </th>
                  <th scope="col" className={cn(SUMMARY_TH_CLASS, "text-right")}>
                    应收合计
                  </th>
                  <th scope="col" className={cn(SUMMARY_TH_CLASS, "text-right")}>
                    已收
                  </th>
                  <th scope="col" className={cn(SUMMARY_TH_CLASS, "text-right")}>
                    待收余额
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
                  const owe = toAmountNumber(group.receivable_out);
                  const sub = `${group.disbursed_order_count} 张已放款${
                    group.pending_order_count > 0
                      ? ` · 另 ${group.pending_order_count} 张待放款`
                      : ""
                  }`;
                  return (
                    <tr
                      key={
                        group.branch_id != null
                          ? `branch-${group.branch_id}`
                          : `name-${group.institution_name}`
                      }
                      onClick={(event) => handleRowClick(event, index)}
                      className={cn(
                        "cursor-pointer transition-colors",
                        isSelected
                          ? "bg-primary-soft hover:bg-primary-soft-strong"
                          : "hover:bg-surface-hover",
                      )}
                    >
                      <td className={SUMMARY_TD_CLASS}>
                        <div className="flex min-w-0 flex-col gap-[3px]">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              toggle(index);
                            }}
                            aria-expanded={isSelected}
                            aria-controls={BANK_DETAIL_PANEL_ID}
                            aria-label={`${isSelected ? "收起" : "查看"} ${group.institution_name} 明细`}
                            className="w-fit max-w-full rounded-[4px] text-left text-[14px] leading-5 font-semibold text-foreground hover:text-primary-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                          >
                            {group.institution_name}
                          </button>
                          <span className="text-[12px] leading-[17px] text-muted-foreground">
                            {sub}
                          </span>
                        </div>
                      </td>
                      <td className={cn(SUMMARY_TD_CLASS, "text-right")}>
                        <span className={AMOUNT_CLASS}>
                          {formatAmount(group.receivable_total)} 积分
                        </span>
                      </td>
                      <td className={cn(SUMMARY_TD_CLASS, "text-right")}>
                        <span className={NUM_CLASS}>
                          {formatAmount(group.receivable_paid)} 积分
                        </span>
                      </td>
                      <td className={cn(SUMMARY_TD_CLASS, "text-right")}>
                        <span className={cn(AMOUNT_CLASS, owe > 0 && "text-primary-text")}>
                          {formatAmount(group.receivable_out)} 积分
                        </span>
                      </td>
                      <td className={SUMMARY_TD_CLASS}>
                        <GroupDueHint
                          dueState={group.due_state}
                          main={group.due_main}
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
                          aria-controls={BANK_DETAIL_PANEL_ID}
                          aria-label={`${isSelected ? "收起" : "查看"} ${group.institution_name} 明细`}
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
                      · {stats.institution_count} 家机构
                    </span>
                  </td>
                  <td className={cn(SUMMARY_TFOOT_TD_CLASS, "text-right")}>
                    <span className={AMOUNT_CLASS}>
                      {formatAmount(stats.receivable_total)} 积分
                    </span>
                  </td>
                  <td className={cn(SUMMARY_TFOOT_TD_CLASS, "text-right")}>
                    <span className={NUM_CLASS}>
                      {formatAmount(stats.receivable_paid)} 积分
                    </span>
                  </td>
                  <td className={cn(SUMMARY_TFOOT_TD_CLASS, "text-right")}>
                    <span
                      className={cn(
                        AMOUNT_CLASS,
                        toAmountNumber(stats.receivable_out) > 0 && "text-primary-text",
                      )}
                    >
                      {formatAmount(stats.receivable_out)} 积分
                    </span>
                  </td>
                  <td className={SUMMARY_TFOOT_TD_CLASS}>
                    {stats.overdue_institution_count > 0 ? (
                      <span className="flex items-center gap-[5px] text-[12px] leading-[18px] font-semibold whitespace-nowrap text-danger-deep">
                        <span
                          aria-hidden="true"
                          className="size-[5px] shrink-0 rounded-full bg-current"
                        />
                        {stats.overdue_institution_count} 家机构有逾期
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
        <div id={BANK_DETAIL_PANEL_ID}>
          {selected ? (
            <BankSettlementDetail group={selected} />
          ) : (
            <CollapsedHint>
              已收起明细。点击上表任意一行的「查看明细」，或直接点击机构行，查看该机构名下的订单应收与到账记录。
            </CollapsedHint>
          )}
        </div>
      ) : null}

      <FinanceFooterNote>
        汇总口径：本页应收、已收、待收与回款均以积分计（1 元 = 1 积分，数值不变）。应收 =
        各财务订单签单确认时锁定的公司端银行政策快照按放款商贷额重算：对公积分 + 对私积分 +
        对公补贴 + 阶段政策 + 特别政策全部计入，与销售政策选对公/对私无关；已收 =
        各订单按结算项确认的到账累计；待收余额 = 应收 − 已收。银行回款以「回款导入」批量确认为主，单笔补录在订单详情；回写已结清的结算项后自动归集到本页与相应签单机构。
      </FinanceFooterNote>
    </div>
  );
}
