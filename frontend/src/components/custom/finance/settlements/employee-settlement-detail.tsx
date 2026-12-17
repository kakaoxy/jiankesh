"use client";

import Link from "next/link";

import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import type {
  FinanceEmployeePayment,
  FinanceEmployeeSettlementGroup,
  FinanceEmployeeSettlementOrder,
} from "@/lib/api/finance";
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
  OrderDueHint,
  RecordListAside,
  SUB_CLASS,
} from "./settlements-shared";

function clientLabel(name: string | null | undefined): string {
  return name && name.trim() ? name : "未填写";
}

/** 到期列：已付清；否则「MM-DD · 剩 N 天 / 逾期 N 天 / 今天到期」按到期状态着色。 */
function employeeOrderDueLabel(order: FinanceEmployeeSettlementOrder): string {
  switch (order.state) {
    case "settled":
      return "已付清";
    case "over":
      return order.note || "已逾期";
    case "soon":
      return order.due_date
        ? `${formatShortDate(order.due_date)} · ${order.note || "即将到期"}`
        : order.note || "即将到期";
    case "later":
      return order.due_date
        ? `${formatShortDate(order.due_date)} · ${order.note || "未到期"}`
        : order.note || "未到期";
    case "pending":
      return order.note || "待放款后起算";
    default:
      return order.note || "—";
  }
}

function PaymentItem({ payment }: { payment: FinanceEmployeePayment }) {
  return (
    <li className="flex gap-2.5 border-b border-divider-soft py-2.5 first:pt-0.5 last:border-b-0">
      <div className="w-[42px] flex-none pt-px font-mono text-[12px] leading-[18px] text-muted-foreground">
        {formatShortDate(payment.date)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-px flex items-center justify-between gap-2">
          <b className="font-mono text-[13px] leading-[18px] font-semibold whitespace-nowrap tabular-nums text-foreground">
            {formatAmount(payment.amount)} 积分
          </b>
          <Link
            href={`/finance/orders/${payment.finance_order_id}`}
            className={ASIDE_LINK_CLASS}
            aria-label={`查看订单 ${payment.finance_no}`}
          >
            查看订单
          </Link>
        </div>
        <div className="text-[12px] leading-[17px] break-keep break-words text-muted-foreground">
          {payment.finance_no} · {payment.channel}
        </div>
        <div className="font-mono text-[12px] leading-[17px] break-all text-muted-foreground">
          {payment.payment_no}
        </div>
      </div>
    </li>
  );
}

/** 员工汇总明细：订单应付明细（左）+ 付款记录（右），只读展示后端汇总值。 */
export function EmployeeSettlementDetail({ group }: { group: FinanceEmployeeSettlementGroup }) {
  const detailSub = `${group.disbursed_order_count} 张已放款订单 · ${group.payment_count} 笔付款记录${
    group.pending_order_count > 0 ? ` · 另有 ${group.pending_order_count} 张待放款` : ""
  }`;

  return (
    <section
      aria-labelledby="employee-detail-title"
      className={cn(FINANCE_CARD_CLASS, "px-6 pt-[22px] pb-6")}
    >
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0">
          <div className="mb-1.5 flex items-center gap-2 text-[12px] leading-4 font-semibold tracking-[0.12em] text-primary-text">
            员工汇总明细
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              aria-hidden="true"
              className="grid size-9 flex-none place-items-center rounded-full border border-primary-border bg-primary-soft text-[14px] leading-5 font-bold text-primary-text"
            >
              {group.initial || "—"}
            </span>
            <h2
              id="employee-detail-title"
              className="m-0 flex flex-wrap items-baseline gap-1.5 text-[18px] leading-7 font-bold text-foreground"
            >
              {group.employee_name}
              <span className="text-[12px] leading-[18px] font-normal text-muted-foreground">
                · 销售
              </span>
            </h2>
          </div>
          <p className="mt-1 mb-0 text-[13px] leading-[18px] text-muted-foreground">{detailSub}</p>
        </div>
        <DetailMetrics
          ariaLabel="所选员工汇总"
          items={[
            { label: "应付合计", value: formatAmount(group.payable_total) },
            { label: "已付", value: formatAmount(group.payable_paid) },
            { label: "未付余额", value: formatAmount(group.payable_out), red: true },
          ]}
        />
      </div>

      <div className="mt-[18px] grid grid-cols-1 gap-6 min-[1101px]:grid-cols-[minmax(0,1fr)_282px] min-[1101px]:items-start">
        <div className="min-w-0">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h3 className="m-0 text-[14px] leading-5 font-bold text-foreground">订单应付明细</h3>
            <span className="text-[12px] leading-[18px] whitespace-nowrap text-muted-foreground">
              共 {group.disbursed_order_count} 张已放款订单
            </span>
          </div>

          {group.orders.length > 0 ? (
            <div className="overflow-x-auto">
              <table
                className={cn(INNER_TABLE_CLASS, "min-w-[640px]")}
                aria-label="订单应付明细"
              >
                <colgroup>
                  <col className="w-[24%]" />
                  <col className="w-[18%]" />
                  <col className="w-[14%]" />
                  <col className="w-[15%]" />
                  <col className="w-[15%]" />
                  <col className="w-[14%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={INNER_TH_CLASS}>
                      财务订单 / 客户
                    </th>
                    <th scope="col" className={INNER_TH_CLASS}>
                      签单机构
                    </th>
                    <th scope="col" className={cn(INNER_TH_CLASS, "text-right")}>
                      应付
                    </th>
                    <th scope="col" className={cn(INNER_TH_CLASS, "text-right")}>
                      已付
                    </th>
                    <th scope="col" className={cn(INNER_TH_CLASS, "text-right")}>
                      未付
                    </th>
                    <th scope="col" className={INNER_TH_CLASS}>
                      到期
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
                        <div className="flex min-w-0 flex-col gap-[3px]">
                          <span className="text-[13px] leading-[18px] font-medium break-words text-foreground">
                            {order.institution_name}
                          </span>
                          <span className={SUB_CLASS}>
                            签单 {formatShortDate(order.sign_date)}
                          </span>
                        </div>
                      </td>
                      <td className={cn(INNER_TD_CLASS, "text-right")}>
                        <span className={cn(AMOUNT_CLASS, "text-[13px] leading-[18px]")}>
                          {formatAmount(order.payable_total)} 积分
                        </span>
                      </td>
                      <td className={cn(INNER_TD_CLASS, "text-right")}>
                        <span className={cn(NUM_CLASS, "text-[13px] leading-[18px]")}>
                          {formatAmount(order.payable_paid)} 积分
                        </span>
                      </td>
                      <td className={cn(INNER_TD_CLASS, "text-right")}>
                        <span
                          className={cn(
                            AMOUNT_CLASS,
                            "text-[13px] leading-[18px]",
                            toAmountNumber(order.payable_out) > 0 && "text-primary-text",
                          )}
                        >
                          {formatAmount(order.payable_out)} 积分
                        </span>
                      </td>
                      <td className={INNER_TD_CLASS}>
                        <OrderDueHint
                          state={order.state}
                          label={employeeOrderDueLabel(order)}
                        />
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
              另有 {group.pending_order_count} 张待放款订单不计入合计、不起算提醒，签单预估应付{" "}
              {formatAmount(group.pending_payable_total)}{" "}
              积分；放款登记后按放款商贷额重算并进入应付汇总。
            </p>
          ) : null}
        </div>

        <RecordListAside
          title="付款记录"
          countText={`共 ${group.payment_count} 笔`}
          hasItems={group.payments.length > 0}
          emptyTitle="尚无付款记录"
          emptyHint="请在对应财务订单详情中点击「登记员工付款」；登记后会自动归集到这里。"
          note="本页只读汇总。付款在财务订单详情中登记，只冲减订单应付总额；自动归集到这里。"
        >
          <ul className="m-0 flex list-none flex-col p-0">
            {group.payments.map((payment) => (
              <PaymentItem key={payment.id} payment={payment} />
            ))}
          </ul>
        </RecordListAside>
      </div>
    </section>
  );
}
