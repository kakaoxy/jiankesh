"use client";

import { formatShortDate } from "@/lib/finance/format";
import { formatWanFromYuan } from "@/lib/money-display";
import type { WorkbenchBankRow, WorkbenchSigningResponse } from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import {
  isZeroAmount,
  maxAmountString,
  percentOf,
  ratioPercentText,
  sumAmountStrings,
} from "@/lib/workbench-format";
import {
  CARD_CLASS,
  CARD_FOOT_CLASS,
  CARD_SUB_CLASS,
  CardTitle,
  EmptyBlock,
  ErrorBlock,
  FIRST_CELL_PAD_CLASS,
  LAST_CELL_PAD_CLASS,
  Meter,
  PeriodBand,
  PersonCell,
  ROW_GRID_3_CLASS,
  ROW_TD_CLASS,
  ROW_TH_CLASS,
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
import {
  LoadingRegion,
  PeriodBandSkeleton,
  Skeleton,
  TableSkeleton,
} from "@/components/custom/workbench/workbench-skeletons";

type BanksViewProps = {
  signing: WorkbenchSigningResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
};

type PeriodLabels = { day: string; week: string; month: string };

function BankRow({ bank, labels }: { bank: WorkbenchBankRow; labels: PeriodLabels }) {
  const primary = bank.bank_name ?? bank.institution_name;
  const meta = bank.bank_name ? bank.institution_name : "签单机构";
  return (
    <tr className={ROW_GRID_3_CLASS}>
      <th scope="row" className={cn(ROW_TH_CLASS, FIRST_CELL_PAD_CLASS)}>
        <PersonCell name={primary} meta={meta} />
      </th>
      <td className={cn(ROW_TD_CLASS, "text-right")}>
        <StatCell stat={bank.day} label={labels.day} />
      </td>
      <td className={cn(ROW_TD_CLASS, "text-right")}>
        <StatCell stat={bank.week} label={labels.week} />
      </td>
      <td className={cn(ROW_TD_CLASS, "text-right", LAST_CELL_PAD_CLASS)}>
        <StatCell stat={bank.month} label={labels.month} />
      </td>
    </tr>
  );
}

function ShareCard({
  signing,
  monthName,
}: {
  signing: WorkbenchSigningResponse;
  monthName: string;
}) {
  // 左表需要保留仅日 / 周命中的机构来核对周期合计；右卡是“当月金额分布”，只看本月数据。
  const banks = signing.banks.filter(
    (bank) => bank.month.count > 0 || !isZeroAmount(bank.month.amount),
  );
  const total = signing.totals.month.amount;
  const maxAmount = maxAmountString(banks.map((bank) => bank.month.amount));
  const top3 = banks.slice(0, 3);
  const top3Sum = sumAmountStrings(top3.map((bank) => bank.month.amount));
  const concentration =
    banks.length > 0 && !isZeroAmount(total) ? `${ratioPercentText(top3Sum, total)}%` : "—";
  const top3Names = top3
    .map((bank) => bank.bank_name ?? bank.institution_name)
    .filter(Boolean)
    .join(" / ");

  return (
    <aside className={cn(CARD_CLASS, "overflow-hidden")} aria-labelledby="bank-share-title">
      <div className="px-6 pt-[22px] max-[640px]:px-[18px]">
        <CardTitle id="bank-share-title">{monthName}金额分布</CardTitle>
        <p className={CARD_SUB_CLASS}>按签单机构 · {monthName}累计</p>
      </div>
      {banks.length === 0 ? (
        <EmptyBlock message="所选月份暂无银行签单" />
      ) : (
        <div className="flex flex-col px-6 pt-1 pb-3.5 max-[640px]:px-[18px]">
          {banks.map((bank, index) => {
            const name = bank.bank_name ?? bank.institution_name;
            return (
              <div
                key={`${bank.bank_branch_id ?? "none"}-${bank.institution_name}-${index}`}
                className="border-b border-divider-soft py-[11px] pb-2.5 last:border-b-0 last:pb-0"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-[13px] leading-[19px] font-semibold break-words text-foreground">
                    {name}
                  </span>
                  <span className="shrink-0 font-mono text-[13px] leading-[19px] font-semibold whitespace-nowrap text-foreground">
                    {formatWanFromYuan(bank.month.amount)}
                  </span>
                </div>
                <Meter
                  value={percentOf(bank.month.amount, maxAmount)}
                  label={`${name} ${monthName}金额相对最高机构`}
                  className="my-[7px] mb-1"
                />
                <div className="flex justify-between gap-2.5 text-[12px] leading-[17px] text-muted-foreground">
                  <span className="min-w-0 break-words">
                    {bank.institution_name} · {bank.month.count} 单
                  </span>
                  <span className="shrink-0 whitespace-nowrap">
                    占比 {ratioPercentText(bank.month.amount, total)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="border-t border-divider-soft bg-surface-group px-6 py-[13px] pb-[15px] text-[13px] leading-5 text-muted-foreground max-[640px]:px-[18px]">
        <div className="text-[12px] leading-[18px] text-muted-foreground">前 3 家签单机构集中度</div>
        <div className="mt-1.5 flex items-baseline gap-[7px] font-mono text-[24px] leading-8 font-bold tracking-[-0.02em] text-primary-text">
          {concentration}
          <small className="font-sans text-[12px] leading-[18px] font-medium tracking-normal text-muted-foreground">
            {monthName}签单金额
          </small>
        </div>
        {top3Names ? (
          <div className="text-[12px] leading-[18px] text-muted-foreground">{top3Names}</div>
        ) : null}
      </div>
      <div className={CARD_FOOT_CLASS}>
        条形长度按金额相对最高机构展示；占比按{monthName}签单商贷额合计计算。
      </div>
    </aside>
  );
}

export function WorkbenchBanksView({ signing, loading, error, onRetry }: BanksViewProps) {
  if (loading) {
    return (
      <LoadingRegion label="银行签单加载中">
        <PeriodBandSkeleton />
        <div className="grid items-start gap-4 min-[1181px]:grid-cols-[minmax(0,1.72fr)_minmax(280px,0.78fr)]">
          <TableSkeleton columns={4} rows={6} />
          <div className={cn(CARD_CLASS, "flex flex-col gap-4 p-6")}>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-4 w-40" />
            </div>
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-1.5 w-full rounded-full" />
              </div>
            ))}
          </div>
        </div>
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
  const banks = signing.banks;

  return (
    <div className="flex flex-col gap-[18px]">
      <PeriodBand signing={signing} />
      <div className="grid items-start gap-4 min-[1181px]:grid-cols-[minmax(0,1.72fr)_minmax(280px,0.78fr)]">
        <section className={cn(CARD_CLASS, "overflow-hidden")} aria-labelledby="bank-table-title">
          <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-[18px] pb-[15px] max-[640px]:px-[18px]">
            <div>
              <CardTitle id="bank-table-title" small="银行按签单机构汇总">
                签单机构明细
              </CardTitle>
              <p className={CARD_SUB_CLASS}>
                同一银行的不同签单机构不合并；{dayName}、{weekName}累计与{monthName}累计同时展示。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
                {banks.length} 家签单机构 · 金额单位：万元
              </span>
            </div>
          </div>
          <div className={TABLE_SCROLL_CLASS}>
            <table className={TABLE_740_CLASS}>
              <caption className="sr-only">签单机构明细</caption>
              <thead className={TABLE_HEAD_CLASS}>
                <tr>
                  <th scope="col" className={cn(TH_CLASS, "w-[31%]", FIRST_CELL_PAD_CLASS)}>
                    签单机构（银行）
                  </th>
                  <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[23%]")}>
                    {labels.day}
                  </th>
                  <th scope="col" className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[23%]")}>
                    {labels.week}
                  </th>
                  <th
                    scope="col"
                    className={cn(TH_CLASS, TH_RIGHT_CLASS, "w-[23%]", LAST_CELL_PAD_CLASS)}
                  >
                    {labels.month}
                  </th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY_CLASS}>
                {banks.length === 0 ? (
                  <TableEmptyRow colSpan={4} message="所选月份暂无银行签单" />
                ) : (
                  banks.map((bank, index) => (
                    <BankRow
                      key={`${bank.bank_branch_id ?? "none"}-${bank.institution_name}-${index}`}
                      bank={bank}
                      labels={shortLabels}
                    />
                  ))
                )}
              </tbody>
              <tfoot className={TABLE_BODY_CLASS}>
                <tr className={FOOT_GRID_3_CLASS}>
                  <th
                    scope="row"
                    className={cn(FOOT_CELL_CLASS, "max-[640px]:col-span-full", FIRST_CELL_PAD_CLASS)}
                  >
                    合计{" "}
                    <span className="text-[12px] font-normal text-muted-foreground">
                      {banks.length} 家机构
                    </span>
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
          <div className={CARD_FOOT_CLASS}>
            按订单签单机构汇总；签单日期落入对应周期且订单未取消。金额取签单商贷额，不含公积金。
          </div>
        </section>
        <ShareCard signing={signing} monthName={monthName} />
      </div>
    </div>
  );
}
