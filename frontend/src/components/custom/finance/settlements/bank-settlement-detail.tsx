"use client";

import Link from "next/link";

import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import type { FinanceBankReceipt, FinanceBankSettlementGroup } from "@/lib/api/finance";
import { formatAmount, formatShortDate, toAmountNumber } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import {
  AMOUNT_CLASS,
  ASIDE_LINK_CLASS,
  DetailMetrics,
  INNER_TABLE_CLASS,
  INNER_TBODY_CLASS,
  INNER_TD_CLASS,
  INNER_TH_CLASS,
  InlineEmpty,
  NUM_CLASS,
  ORDER_LINK_CLASS,
  RecordListAside,
  SUB_CLASS,
} from "./settlements-shared";

function clientLabel(name: string | null | undefined): string {
  return name && name.trim() ? name : "未填写";
}

function ReceiptItem({ receipt }: { receipt: FinanceBankReceipt }) {
  return (
    <li className="flex gap-2.5 border-b border-divider-soft py-2.5 first:pt-0.5 last:border-b-0">
      <div className="w-[42px] flex-none pt-px font-mono text-[12px] leading-[18px] text-muted-foreground">
        {formatShortDate(receipt.date)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-px flex items-center justify-between gap-2">
          <b className="font-mono text-[13px] leading-[18px] font-semibold whitespace-nowrap tabular-nums text-foreground">
            {formatAmount(receipt.amount)} 积分
          </b>
          <Link
            href={`/finance/orders/${receipt.finance_order_id}`}
            className={ASIDE_LINK_CLASS}
            aria-label={`查看订单 ${receipt.finance_no}`}
          >
            查看订单
          </Link>
        </div>
        <div className="text-[12px] leading-[17px] break-keep break-words text-muted-foreground">
          {receipt.finance_no} · {clientLabel(receipt.client_name)} · {receipt.channel}
        </div>
        <div className="font-mono text-[12px] leading-[17px] break-all text-muted-foreground">
          {receipt.receipt_no}
        </div>
      </div>
    </li>
  );
}

/** 机构汇总明细：订单应收明细（左）+ 到账记录（右），只读展示后端汇总值。 */
export function BankSettlementDetail({ group }: { group: FinanceBankSettlementGroup }) {
  const detailSub = `${group.disbursed_order_count} 张已放款订单 · ${group.receipt_count} 笔到账${
    group.pending_order_count > 0 ? ` · 另有 ${group.pending_order_count} 张待放款` : ""
  }`;

  return (
    <section
      aria-labelledby="bank-detail-title"
      className={cn(FINANCE_CARD_CLASS, "px-6 pt-[22px] pb-6")}
    >
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0">
          <div className="mb-1.5 flex items-center gap-2 text-[12px] leading-4 font-semibold tracking-[0.12em] text-primary-text">
            机构汇总明细
          </div>
          <h2 id="bank-detail-title" className="m-0 text-[18px] leading-7 font-bold text-foreground">
            {group.institution_name}
          </h2>
          <p className="mt-1 mb-0 text-[13px] leading-[18px] text-muted-foreground">{detailSub}</p>
        </div>
        <DetailMetrics
          ariaLabel="所选机构汇总"
          items={[
            { label: "应收合计", value: formatAmount(group.receivable_total) },
            { label: "已收", value: formatAmount(group.receivable_paid) },
            { label: "待收余额", value: formatAmount(group.receivable_out), red: true },
          ]}
        />
      </div>

      <div className="mt-[18px] grid grid-cols-1 gap-6 min-[1101px]:grid-cols-[minmax(0,1fr)_310px] min-[1101px]:items-start">
        <div className="min-w-0">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h3 className="m-0 text-[14px] leading-5 font-bold text-foreground">订单应收明细</h3>
            <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
              共 {group.disbursed_order_count} 张已放款订单
            </span>
          </div>

          {group.orders.length > 0 ? (
            <div className="overflow-x-auto">
              <table className={INNER_TABLE_CLASS} aria-label="订单应收明细">
                <colgroup>
                  <col className="w-[31%]" />
                  <col className="w-[20%]" />
                  <col className="w-[17%]" />
                  <col className="w-[16%]" />
                  <col className="w-[16%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={INNER_TH_CLASS}>
                      财务订单 / 客户
                    </th>
                    <th scope="col" className={INNER_TH_CLASS}>
                      签单 / 放款
                    </th>
                    <th scope="col" className={cn(INNER_TH_CLASS, "text-right")}>
                      应收
                    </th>
                    <th scope="col" className={cn(INNER_TH_CLASS, "text-right")}>
                      已收
                    </th>
                    <th scope="col" className={cn(INNER_TH_CLASS, "text-right")}>
                      待收
                    </th>
                  </tr>
                </thead>
                <tbody className={INNER_TBODY_CLASS}>
                  {group.orders.map((order) => (
                    <tr key={order.finance_order_id}>
                      <td className={INNER_TD_CLASS}>
                        <div className="flex min-w-0 flex-col gap-[3px]">
                          <Link
                            href={`/finance/orders/${order.finance_order_id}`}
                            className={ORDER_LINK_CLASS}
                            aria-label={`查看财务订单 ${order.finance_no}`}
                          >
                            {order.finance_no}
                          </Link>
                          <span className={SUB_CLASS}>
                            {order.order_no} · {clientLabel(order.client_name)}
                          </span>
                        </div>
                      </td>
                      <td className={INNER_TD_CLASS}>
                        <div className="flex flex-col gap-[3px]">
                          <span className="text-[13px] leading-[18px] font-semibold whitespace-nowrap tabular-nums text-foreground">
                            签单 {formatShortDate(order.sign_date)}
                          </span>
                          <span className={SUB_CLASS}>
                            放款 {formatShortDate(order.disbursement_date)}
                          </span>
                        </div>
                      </td>
                      <td className={cn(INNER_TD_CLASS, "text-right")}>
                        <span className={cn(AMOUNT_CLASS, "text-[13px] leading-[18px]")}>
                          {formatAmount(order.receivable_total)} 积分
                        </span>
                      </td>
                      <td className={cn(INNER_TD_CLASS, "text-right")}>
                        <span className={cn(NUM_CLASS, "text-[13px] leading-[18px]")}>
                          {formatAmount(order.receivable_paid)} 积分
                        </span>
                      </td>
                      <td className={cn(INNER_TD_CLASS, "text-right")}>
                        <span
                          className={cn(
                            AMOUNT_CLASS,
                            "text-[13px] leading-[18px]",
                            toAmountNumber(order.receivable_out) > 0 && "text-primary-text",
                          )}
                        >
                          {formatAmount(order.receivable_out)} 积分
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <InlineEmpty>暂无已放款订单</InlineEmpty>
          )}

          {group.pending_order_count > 0 ? (
            <p className="mt-2 mb-0 text-[12px] leading-[18px] text-muted-foreground">
              另有 {group.pending_order_count} 张待放款订单不计入合计，签单预估应收{" "}
              {formatAmount(group.pending_receivable_total)} 积分；放款登记后进入应收汇总。
            </p>
          ) : null}
        </div>

        <RecordListAside
          title="到账记录"
          countText={`共 ${group.receipt_count} 笔`}
          hasItems={group.receipts.length > 0}
          emptyTitle="暂无到账记录"
          emptyHint="对应订单还未登记到账。请走「回款导入」批量导入，或在财务订单详情单笔补录。"
          note="本页只读汇总。银行回款以「回款导入」批量确认为主，单笔补录在订单详情；确认结算项后自动归集到这里。"
        >
          <ul className="m-0 flex list-none flex-col p-0">
            {group.receipts.map((receipt) => (
              <ReceiptItem key={receipt.id} receipt={receipt} />
            ))}
          </ul>
        </RecordListAside>
      </div>
    </section>
  );
}
