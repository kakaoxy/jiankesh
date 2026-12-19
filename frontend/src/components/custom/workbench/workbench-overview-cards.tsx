"use client";

import { formatAmount, formatShortDate } from "@/lib/finance/format";
import { formatWanFromYuan } from "@/lib/money-display";
import type { WorkbenchFinanceResponse, WorkbenchSigningResponse } from "@/lib/api/workbench";
import { cn } from "@/lib/utils";
import {
  isZeroAmount,
  maxAmountString,
  monthNumberLabel,
  percentOf,
  ratioPercentText,
  relativeBarHeight,
  sumAmountStrings,
} from "@/lib/workbench-format";
import {
  Badge,
  CARD_CLASS,
  CARD_FOOT_CLASS,
  CARD_PAD_CLASS,
  CARD_SUB_CLASS,
  CardTitle,
  EmptyBlock,
  InlineError,
  InlineLinkButton,
  Meter,
} from "@/components/custom/workbench/workbench-shared";
import { Skeleton } from "@/components/custom/workbench/workbench-skeletons";

export function TrendChart({ signing }: { signing: WorkbenchSigningResponse }) {
  const trend = signing.trend;
  const maxAmount = maxAmountString(trend.map((item) => item.amount));
  const monthLabel = monthNumberLabel(signing.month);
  const monthName = signing.is_current_month ? "本月" : "当月";
  const allZero = trend.every((item) => item.count === 0 && isZeroAmount(item.amount));
  const ariaLabel = allZero
    ? "所选月份暂无签单记录"
    : `近六个月签单金额趋势：${trend
        .map((item) => `${monthNumberLabel(item.month)} ${formatWanFromYuan(item.amount)}`)
        .join("，")}`;

  return (
    <section className={cn(CARD_CLASS, "min-w-0")} aria-labelledby="wb-trend-title">
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5 max-[640px]:gap-2.5 max-[640px]:px-[18px]">
        <div>
          <CardTitle id="wb-trend-title" small="签单商贷额 · 万元">
            近 6 个月签单
          </CardTitle>
          <p className={CARD_SUB_CLASS}>
            按签单日期归月；{monthLabel}为 {formatShortDate(signing.periods.month.start)} 至{" "}
            {formatShortDate(signing.periods.month.end)} 的累计值。
          </p>
        </div>
        <Badge tone="red" dot>
          {monthName} {signing.totals.month.count} 单
        </Badge>
      </div>
      <div
        role="img"
        aria-label={ariaLabel}
        className="flex h-[218px] items-end gap-3 px-6 pt-4 max-[640px]:gap-1.5 max-[640px]:px-3.5"
      >
        {trend.map((item, index) => {
          const isCurrent = index === trend.length - 1;
          const height = relativeBarHeight(item.amount, maxAmount, 132);
          return (
            <div
              key={item.month}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
            >
              <span className="shrink-0 font-mono text-[12px] leading-4 font-semibold whitespace-nowrap text-foreground max-[640px]:max-w-full max-[640px]:text-center max-[640px]:break-all max-[640px]:whitespace-normal">
                {formatWanFromYuan(item.amount, { unit: false })}
              </span>
              <span
                aria-hidden="true"
                style={{ height: `${height}px` }}
                className={cn(
                  "block w-[min(54px,62%)] shrink-0 rounded-t-[4px]",
                  isCurrent ? "bg-primary" : "bg-primary/60",
                )}
              />
              <span className="mt-0.5 shrink-0 text-[13px] leading-[18px] font-semibold text-foreground">
                {monthNumberLabel(item.month)}
              </span>
              <span className="shrink-0 text-[12px] leading-4 whitespace-nowrap text-muted-foreground">
                {item.count} 单
              </span>
            </div>
          );
        })}
      </div>
      <div className={CARD_FOOT_CLASS}>
        金额取签单商贷额，不含公积金；仅统计已签单且未取消的订单。
      </div>
    </section>
  );
}

function SnapshotBodySkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-4 px-6 pt-4 pb-2 max-[640px]:px-[18px]">
      {[0, 1, 2].map((index) => (
        <div key={index} className="border-b border-divider-soft pb-3 last:border-b-0">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-5 w-28" />
          </div>
          <Skeleton className="mt-2 h-1 w-full" />
          <Skeleton className="mt-2 h-3 w-48 max-w-full" />
        </div>
      ))}
    </div>
  );
}

function SnapshotBody({ finance }: { finance: WorkbenchFinanceResponse }) {
  const { receivable, payable, company_advance } = finance.summary;
  const empty =
    isZeroAmount(receivable.total) &&
    isZeroAmount(payable.total) &&
    isZeroAmount(company_advance.amount);

  return (
    <div className="flex flex-1 flex-col px-6 pt-1.5 pb-1 max-[640px]:px-[18px]">
      {empty ? (
        <p className="mt-2 mb-0 text-[12px] leading-[18px] text-muted-foreground">
          所选月份暂无已放款财务订单
        </p>
      ) : null}
      <div className="border-b border-divider-soft py-[13px] pb-3">
        <div className="flex items-baseline justify-between gap-2.5">
          <span className="text-[13px] leading-5 font-medium text-muted-foreground">对银行应收</span>
          <span className="font-mono text-[16px] leading-[22px] font-semibold whitespace-nowrap tabular-nums text-foreground">
            {formatAmount(receivable.total)}
            <small className="ml-1 font-sans text-[12px] font-medium text-muted-foreground">积分</small>
          </span>
        </div>
        <Meter
          value={Number(receivable.paid_pct)}
          label={`对银行应收收款进度 ${receivable.paid_pct}%`}
          className="my-2 h-1"
        />
        <div className="flex justify-between gap-2.5 text-[12px] leading-[17px] text-muted-foreground">
          <span>
            已收{" "}
            <b className="font-semibold tabular-nums text-foreground">
              {formatAmount(receivable.paid)}
            </b>
          </span>
          <span>
            未收{" "}
            <b className="font-semibold tabular-nums text-primary-text">
              {formatAmount(receivable.outstanding)}
            </b>
          </span>
        </div>
      </div>
      <div className="border-b border-divider-soft py-[13px] pb-3">
        <div className="flex items-baseline justify-between gap-2.5">
          <span className="flex flex-wrap items-center gap-1.5 text-[13px] leading-5 font-medium text-muted-foreground">
            对员工应付
            <Badge tone="grey">含垫付补贴</Badge>
          </span>
          <span className="font-mono text-[16px] leading-[22px] font-semibold whitespace-nowrap tabular-nums text-foreground">
            {formatAmount(payable.total)}
            <small className="ml-1 font-sans text-[12px] font-medium text-muted-foreground">积分</small>
          </span>
        </div>
        <Meter
          value={Number(payable.paid_pct)}
          label={`对员工应付付款进度 ${payable.paid_pct}%`}
          className="my-2 h-1"
        />
        <div className="flex justify-between gap-2.5 text-[12px] leading-[17px] text-muted-foreground">
          <span>
            已付{" "}
            <b className="font-semibold tabular-nums text-foreground">
              {formatAmount(payable.paid)}
            </b>
          </span>
          <span>
            未付{" "}
            <b className="font-semibold tabular-nums text-primary-text">
              {formatAmount(payable.outstanding)}
            </b>
          </span>
        </div>
      </div>
      <div className="py-[13px] pb-1">
        <div className="flex items-baseline justify-between gap-2.5">
          <span className="text-[13px] leading-5 font-medium text-muted-foreground">公司垫款</span>
          <span className="font-mono text-[16px] leading-[22px] font-semibold whitespace-nowrap tabular-nums text-foreground">
            {formatAmount(company_advance.amount)}
            <small className="ml-1 font-sans text-[12px] font-medium text-muted-foreground">积分</small>
          </span>
        </div>
        <div className="mt-2 flex justify-between gap-2.5 text-[12px] leading-[17px] text-muted-foreground">
          <span>
            已结算员工{" "}
            <b className="font-semibold tabular-nums text-foreground">
              {company_advance.order_count} 单
            </b>
          </span>
          <span>
            涉及{" "}
            <b className="font-semibold tabular-nums text-foreground">
              {company_advance.people_count} 人
            </b>{" "}
            · 银行未结清
          </span>
        </div>
      </div>
    </div>
  );
}

export function FinanceSnapshot({
  finance,
  loading,
  error,
  onRetry,
  monthLabel,
  onOpenFinance,
}: {
  finance: WorkbenchFinanceResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  monthLabel: string;
  onOpenFinance: () => void;
}) {
  return (
    <section
      className={cn(CARD_CLASS, "flex min-w-0 flex-col")}
      aria-labelledby="wb-fin-snapshot-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-[22px] max-[640px]:gap-2.5 max-[640px]:px-[18px]">
        <div>
          <CardTitle id="wb-fin-snapshot-title" small={monthLabel || undefined}>
            财务快照
          </CardTitle>
          <p className={CARD_SUB_CLASS}>已放款财务订单 · 以积分计</p>
        </div>
        <InlineLinkButton onClick={onOpenFinance}>查看财务情况 →</InlineLinkButton>
      </div>
      {loading ? (
        <SnapshotBodySkeleton />
      ) : error ? (
        <div className="px-6 pt-3 pb-2 max-[640px]:px-[18px]">
          <InlineError message={`财务数据加载失败：${error}`} onRetry={onRetry} />
        </div>
      ) : finance ? (
        <SnapshotBody finance={finance} />
      ) : (
        <div className="px-6 pt-3 pb-2 max-[640px]:px-[18px]">
          <InlineError message="财务数据尚未加载，请重试。" onRetry={onRetry} />
        </div>
      )}
      <div className={cn(CARD_FOOT_CLASS, "mt-auto")}>
        公司垫款 = 银行未结清但已结算给员工的金额；员工垫付补贴已含在员工应付中，不重复加总；不计入绩效内佣。
      </div>
    </section>
  );
}

export function PeopleTopCard({
  signing,
  onOpen,
}: {
  signing: WorkbenchSigningResponse;
  onOpen: () => void;
}) {
  const hasMonthSigning =
    signing.totals.month.count > 0 || !isZeroAmount(signing.totals.month.amount);
  const rows = hasMonthSigning ? signing.people.all.slice(0, 5) : [];
  const monthName = signing.is_current_month ? "本月" : "当月";

  return (
    <section className={cn(CARD_CLASS, "min-w-0")} aria-labelledby="wb-people-top-title">
      <div className={cn("flex flex-wrap items-start justify-between gap-4", CARD_PAD_CLASS)}>
        <div>
          <CardTitle id="wb-people-top-title" small={`${monthName}前 5`}>
            个人签单
          </CardTitle>
          <p className={CARD_SUB_CLASS}>
            按报单人{monthName}签单商贷额排序；分组仅在工作台展示。
          </p>
        </div>
        <InlineLinkButton onClick={onOpen}>查看个人签单 →</InlineLinkButton>
      </div>
      {rows.length === 0 ? (
        <EmptyBlock message="所选月份暂无签单记录" />
      ) : (
        <ol className="m-0 flex list-none flex-col px-6 pt-1 pb-2.5 max-[640px]:px-[18px]">
          {rows.map((row, index) => (
            <li
              key={row.user_id ?? `virtual-${index}`}
              className="flex items-center gap-[11px] border-b border-divider-soft py-[11px] last:border-b-0"
            >
              <span
                className={cn(
                  "w-[22px] shrink-0 text-center font-mono text-[12px] leading-[18px]",
                  index < 3 ? "font-semibold text-primary-text" : "text-muted-foreground",
                )}
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span
                aria-hidden="true"
                className="grid size-[30px] shrink-0 place-items-center rounded-full bg-surface text-[12px] leading-4 font-semibold text-foreground"
              >
                {Array.from(row.name)[0] ?? "—"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] leading-5 font-semibold break-words text-foreground">
                  {row.name}
                </div>
                <div className="mt-px text-[12px] leading-[17px] break-words text-muted-foreground">
                  {row.group_name ?? "未分组"} · 报单人
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-mono text-[14px] leading-5 font-semibold whitespace-nowrap text-foreground">
                  {formatWanFromYuan(row.month.amount)}
                </div>
                <div className="mt-px text-[12px] leading-[17px] whitespace-nowrap text-muted-foreground">
                  {row.month.count} 单
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className={CARD_FOOT_CLASS}>
        报单人分组只用于工作台的展示与筛选，不改变订单归属、销售人分配与绩效归属。
      </div>
    </section>
  );
}

export function BanksTopCard({
  signing,
  onOpen,
}: {
  signing: WorkbenchSigningResponse;
  onOpen: () => void;
}) {
  // 周跨上月时 banks 仍包含仅周命中的机构；月度 Top5 只看本月有单量或金额的机构。
  const monthBanks = signing.banks.filter(
    (bank) => bank.month.count > 0 || !isZeroAmount(bank.month.amount),
  );
  const banks = monthBanks.slice(0, 5);
  const total = signing.totals.month.amount;
  const maxAmount = maxAmountString(monthBanks.map((bank) => bank.month.amount));
  const top3 = sumAmountStrings(monthBanks.slice(0, 3).map((bank) => bank.month.amount));
  const monthName = signing.is_current_month ? "本月" : "当月";
  const hasBanks = monthBanks.length > 0;
  const concentration =
    hasBanks && !isZeroAmount(total)
      ? `前 3 家签单机构贡献${monthName}签单金额的 ${ratioPercentText(top3, total)}%。`
      : "前 3 家签单机构集中度 —。";

  return (
    <section className={cn(CARD_CLASS, "min-w-0")} aria-labelledby="wb-bank-top-title">
      <div className={cn("flex flex-wrap items-start justify-between gap-4", CARD_PAD_CLASS)}>
        <div>
          <CardTitle id="wb-bank-top-title" small={`${monthName}前 5`}>
            银行签单
          </CardTitle>
          <p className={CARD_SUB_CLASS}>按签单机构汇总{monthName}签单商贷额。</p>
        </div>
        <InlineLinkButton onClick={onOpen}>查看银行签单 →</InlineLinkButton>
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
                  <span className="flex min-w-0 items-center gap-2 text-[14px] leading-5 font-semibold text-foreground">
                    <span
                      className={cn(
                        "w-4 shrink-0 text-left font-mono text-[12px] leading-[18px]",
                        index < 3 ? "font-semibold text-primary-text" : "text-muted-foreground",
                      )}
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="min-w-0 break-words">{name}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[13px] leading-5 font-semibold whitespace-nowrap text-foreground">
                    {formatWanFromYuan(bank.month.amount)}
                  </span>
                </div>
                <Meter
                  value={percentOf(bank.month.amount, maxAmount)}
                  label={`${name} ${monthName}签单金额相对最高机构`}
                  className="my-[7px] mb-1 ml-6 h-[5px]"
                />
                <div className="ml-6 flex justify-between gap-2.5 text-[12px] leading-[17px] text-muted-foreground">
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
      <div className={CARD_FOOT_CLASS}>{concentration}</div>
    </section>
  );
}

export function MySigningCard({ signing }: { signing: WorkbenchSigningResponse }) {
  const monthName = signing.is_current_month ? "本月" : "当月";
  const row = signing.people.all[0];

  return (
    <section className={cn(CARD_CLASS, "min-w-0")} aria-labelledby="wb-my-signing-title">
      <div className={cn("flex flex-wrap items-start justify-between gap-4", CARD_PAD_CLASS)}>
        <div>
          <CardTitle id="wb-my-signing-title" small={`${row?.name ?? "本人"} · ${monthName}`}>
            我的签单
          </CardTitle>
          <p className={CARD_SUB_CLASS}>仅展示本人签单，不展示全员排行与财务情况。</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-8 px-6 pb-5 max-[640px]:gap-4 max-[640px]:px-[18px]">
        <div>
          <span className="block text-[12px] leading-4 font-medium text-muted-foreground">
            {monthName}单量
          </span>
          <span className="mt-1 inline-flex items-baseline gap-[5px] font-mono text-[32px] leading-10 font-bold tabular-nums text-foreground">
            {signing.totals.month.count}
            <span className="font-sans text-[13px] leading-[18px] font-medium text-muted-foreground">
              单
            </span>
          </span>
        </div>
        <div className="border-l border-divider-soft pl-8 max-[640px]:pl-4">
          <span className="block text-[12px] leading-4 font-medium text-muted-foreground">
            {monthName}签单商贷额
          </span>
          <span className="mt-1 inline-flex items-baseline gap-[5px] font-mono text-[32px] leading-10 font-bold tabular-nums text-foreground">
            {formatWanFromYuan(signing.totals.month.amount, { unit: false })}
            <span className="font-sans text-[13px] leading-[18px] font-medium text-muted-foreground">
              万
            </span>
          </span>
        </div>
      </div>
    </section>
  );
}
