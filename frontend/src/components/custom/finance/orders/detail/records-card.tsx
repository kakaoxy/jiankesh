"use client";

import * as React from "react";

import { EmptyState } from "@/components/custom/empty-state";
import {
  FINANCE_CARD_CLASS,
  FINANCE_TABLE_CLASS,
  FINANCE_TD_CLASS,
  FINANCE_TH_CLASS,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import type { FinanceSettlementRecord } from "@/lib/api/finance";
import { formatAmount } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

const TABLE_CLASS = cn(FINANCE_TABLE_CLASS, "min-w-[920px]");
const TH_CLASS = cn(FINANCE_TH_CLASS, "first:pl-5 last:pr-5 min-[1101px]:first:pl-6 min-[1101px]:last:pr-6");
const TD_CLASS = cn(FINANCE_TD_CLASS, "first:pl-5 last:pr-5 min-[1101px]:first:pl-6 min-[1101px]:last:pr-6");

export function RecordsCard({ records }: { records: FinanceSettlementRecord[] }) {
  return (
    <section
      id="finance-records"
      className={cn(FINANCE_CARD_CLASS, "scroll-mt-6 overflow-hidden")}
      aria-labelledby="finance-records-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-[22px] pb-4 min-[1101px]:px-6">
        <div className="min-w-0">
          <h2
            id="finance-records-title"
            className="m-0 text-[16px] leading-6 font-bold text-foreground"
          >
            本单结算记录
          </h2>
          <p className="mt-1 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            共 {records.length} 笔 · 银行回款按结算项整项结清，员工付款只记积分总额、不按政策项分摊
          </p>
        </div>
        <span className="pt-1 text-[12px] leading-[18px] text-muted-foreground">
          财务仅新增；修改/删除仅管理员 · 操作留审计
        </span>
      </div>

      {records.length === 0 ? (
        <div className="border-t border-divider-soft px-5 min-[1101px]:px-6">
          <EmptyState
            className="min-h-[190px]"
            title="本单暂无结算记录"
            description="登记银行到账或员工付款后，记录会按发生日期倒序显示在这里，供对账追溯。"
          />
        </div>
      ) : (
        <div className="overflow-x-auto border-t border-divider-soft">
          <table className={TABLE_CLASS}>
            <thead>
              <tr>
                <th scope="col" className={cn(TH_CLASS, "w-[13%]")}>
                  发生日期
                </th>
                <th scope="col" className={cn(TH_CLASS, "w-[10%]")}>
                  类型
                </th>
                <th scope="col" className={cn(TH_CLASS, "w-[21%]")}>
                  对方 / 录入入口
                </th>
                <th scope="col" className={cn(TH_CLASS, "w-[14%]")}>
                  发生积分
                </th>
                <th scope="col" className={cn(TH_CLASS, "w-[30%]")}>
                  结算项 / 凭证
                </th>
                <th scope="col" className={cn(TH_CLASS, "w-[12%]")}>
                  登记人
                </th>
              </tr>
            </thead>
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {records.map((record) => {
                const isReceipt = record.kind === "receipt";
                return (
                  <tr key={record.key}>
                    <td className={TD_CLASS}>
                      <div className="font-medium whitespace-nowrap text-foreground tabular-nums">
                        {record.date}
                      </div>
                      <div className="mt-0.5 text-[12px] leading-4 text-muted-foreground">
                        {isReceipt ? "已到账" : "已入账"}
                      </div>
                    </td>
                    <td className={TD_CLASS}>
                      <FinancePill tone={isReceipt ? "green" : "orange"}>
                        {record.type_label || (isReceipt ? "银行到账" : "员工付款")}
                      </FinancePill>
                    </td>
                    <td className={TD_CLASS}>
                      <div className="font-medium break-words text-foreground">
                        {record.party || "—"}
                      </div>
                      <div className="mt-0.5 text-[12px] leading-[18px] break-words text-muted-foreground">
                        {record.channel || "—"}
                      </div>
                    </td>
                    <td className={TD_CLASS}>
                      <span
                        className={cn(
                          "font-mono text-[13px] font-semibold whitespace-nowrap tabular-nums",
                          isReceipt ? "text-pill-green-ink" : "text-primary-text",
                        )}
                      >
                        {isReceipt ? "+" : "−"}
                        {formatAmount(record.amount)} 积分
                      </span>
                    </td>
                    <td className={TD_CLASS}>
                      <div className="break-words text-foreground">
                        {record.allocation_text || "—"}
                      </div>
                      <div className="mt-0.5 text-[12px] leading-[18px] break-words text-muted-foreground">
                        {record.reference_text || "—"}
                      </div>
                    </td>
                    <td className={TD_CLASS}>
                      <span className="whitespace-nowrap text-foreground">
                        {record.operator_name || "—"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
