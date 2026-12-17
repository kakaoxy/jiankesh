"use client";

import { BadgePercent, Landmark } from "lucide-react";

import { SalesPolicyTagList } from "@/components/custom/orders/sales-policy-tags";
import { Pill } from "@/components/custom/orders/order-ui";
import { SalesInfo, SalesInfoGrid } from "@/components/custom/orders/sales-review-parts";
import { bankName, formatMoney, formatWan, type SplitAmounts } from "@/lib/orders/presentation";
import { phaseLabel } from "@/lib/orders/lifecycle";
import type { Order } from "@/lib/orders/types";

export function SalesReviewInfoSections({
  order,
  approval,
  appliedCommercial,
  appliedHint,
  downPayment,
  approvalSplit,
  approved,
  approvedCommercial,
  approvalHint,
  rejected,
  condition,
  rebate,
  policyBase,
  policyDetail,
  financeNo,
}: {
  order: Order;
  approval: NonNullable<Order["approval"]>;
  appliedCommercial: number;
  appliedHint: string;
  downPayment: number | null;
  approvalSplit: SplitAmounts;
  approved: number;
  approvedCommercial: number;
  approvalHint: string;
  rejected: boolean;
  condition: string;
  rebate: number | null;
  policyBase: string;
  policyDetail: Order["salesPolicyDetail"];
  financeNo: string;
}) {
  return (
    <>
      <section className="rounded-[12px] border border-border bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3">
          <h2 className="text-[13px] font-semibold text-foreground">订单信息</h2>
          <span className="text-[12px] text-muted-foreground">签单确认后只读</span>
        </div>
        <div className="px-4 py-3.5">
          <SalesInfoGrid
            items={[
              { label: "订单编号", value: order.orderNo, mono: true },
              { label: "签单日期", value: order.signDate || "未登记" },
              { label: "签单门店", value: order.store },
              { label: "销售人", value: order.sales },
              { label: "贷款方式", value: order.loanMethod ? `${order.loanMethod} · ${order.loanCount ?? "—"}` : "—" },
              {
                label: "申请商贷",
                value: `${formatWan(appliedCommercial)} 万`,
                hint: appliedHint || undefined,
              },
              { label: "合同价", value: `${formatWan(order.contractAmount)} 万`, muted: true },
              {
                label: "首付",
                value: `${formatWan(order.contractAmount - order.amount)} 万 · ${downPayment === null ? "—" : `${downPayment.toFixed(1)}%`}`,
                hint: "按合计贷款测算",
                muted: true,
              },
              { label: "当前状态", value: phaseLabel(order) },
              { label: "物业地址", value: order.propertyAddress ?? "未提供", full: true },
              { label: "签单地址", value: order.address ?? "未提供", full: true },
            ]}
          />
        </div>
      </section>

      <section className="rounded-[12px] border border-border bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3">
          <h2 className="text-[13px] font-semibold text-foreground">签单银行</h2>
          <span className="inline-flex h-[19px] items-center gap-1 rounded-full bg-pill-green px-1.5 text-[12px] font-medium text-pill-green-ink">
            <span className="size-1 rounded-full bg-current" />已分配
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-10 items-center justify-center rounded-[8px] border border-border bg-white text-[13px] font-bold text-primary-text"><Landmark aria-hidden="true" className="size-4" /></span>
            <div>
              <p className="text-[13px] font-semibold text-foreground">{bankName(order.bankShort)}</p>
              <p className="text-[12px] text-muted-foreground">签单机构简称 · 由跟单人分配</p>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 border-t border-divider px-4 py-3 sm:grid-cols-3">
          <SalesInfo label="跟单人" value={order.owner || "未分配"} />
          <SalesInfo label="接待人" value={order.receiver || "不指定"} />
          <SalesInfo label="分配状态" value="已分配 · 已签单" />
        </div>
        <p className="border-t border-divider px-4 py-2 text-[12px] text-muted-foreground">
          银行全称、信贷员与内部政策仅内部作业可见；销售端仅展示机构简称。
        </p>
      </section>

      <div className="grid gap-3.5 md:grid-cols-2">
        <section className="rounded-[12px] border border-border bg-card">
          <div className="flex items-center justify-between border-b border-divider px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[13px] font-semibold text-foreground">审批结果</h2>
              {rejected ? <Pill tone="red">审批未通过</Pill> : null}
            </div>
            <span className="text-[12px] text-muted-foreground">银行批复 · 只读</span>
          </div>
          <div className="px-4 py-3.5">
            <SalesInfoGrid
              columns={2}
              items={[
                {
                  label: rejected ? "审批未通过日期" : "审批通过日期",
                  value: approval.date,
                },
                { label: "再次确认银行", value: approval.bank || "—" },
                {
                  label: "实际审批商贷",
                  value: `${formatWan(approvedCommercial)} 万`,
                  accent: true,
                  hint: rejected ? "审批未通过 · 金额按 0 记" : approvalHint || undefined,
                },
                {
                  label: "实际审批公积金",
                  value:
                    approvalSplit.fund === undefined
                      ? "—"
                      : `${formatWan(approvalSplit.fund)} 万`,
                  muted: true,
                },
                { label: "实际审批总额", value: `${formatWan(approved)} 万`, muted: true },
                { label: "放款条件", value: condition },
                { label: "备注", value: approval.note || "—", full: true },
              ]}
            />
          </div>
        </section>

        <section className="rounded-[12px] border border-border bg-card">
          <div className="flex items-center justify-between border-b border-divider px-4 py-3">
            <h2 className="text-[13px] font-semibold text-foreground">返佣与提成</h2>
            <span className="inline-flex h-[19px] items-center rounded-full bg-pill-amber px-1.5 text-[12px] font-medium text-pill-amber-ink">待回款</span>
          </div>
          <div className="px-4 py-3.5">
            <p className="text-[12px] text-muted-foreground">预计返佣</p>
            <p className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-primary-text">
              {rebate === null ? "—" : <>{formatMoney(rebate)} <span className="text-[12px] font-medium">元</span></>}
            </p>
            <div className="mt-2 space-y-1 text-[12px] text-muted-foreground">
              <p className="flex justify-between gap-3"><span className="shrink-0">计算口径</span><span className="text-right text-foreground">{policyBase}</span></p>
              {policyDetail ? <SalesPolicyTagList detail={policyDetail} className="mt-1.5" /> : null}
              <p className="flex justify-between"><span>结算节点</span><span className="text-foreground">放款后计入 · 归档后结算</span></p>
              <p className="flex justify-between"><span>财务订单</span><span className="font-mono text-foreground">{financeNo}</span></p>
            </div>
            <p className="mt-2 flex items-start gap-1 border-t border-divider pt-2 text-[12px] leading-[1.5] text-muted-foreground">
              <BadgePercent aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              预计返佣按签单销售政策预估，放款登记后按商贷放款额重算结算；业务确认未完成前返佣冻结，最终金额以回款与财务结算为准。
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
