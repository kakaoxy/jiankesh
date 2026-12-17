"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import {
  InfoGrid,
  OrderPanel,
  OrderScreenHeader,
  Pill,
  RailCard,
  SectionTitle,
  SuccessBanner,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import {
  formatMoney,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  secondaryLoanHint,
} from "@/lib/orders/presentation";
import { SalesPolicyTags } from "@/components/custom/orders/sales-policy-tags";
import type { Order } from "@/lib/orders/types";

export function SignSuccess({
  order,
  orderNo,
  financeNo,
  signDate,
  costIncurred,
  costValue,
  address,
  propertyAddress,
  supervision,
  agency,
  otherAgency,
  nextHref,
  nextLabel = "下一步：登记审批",
}: {
  order: Order;
  orderNo: string;
  financeNo: string;
  signDate: string;
  costIncurred: boolean;
  costValue: number;
  address: string;
  propertyAddress: string;
  supervision: string;
  agency: string;
  otherAgency: string;
  nextHref?: string;
  nextLabel?: string;
}) {
  const split = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  const commercialAmount = primaryLoanAmount(order.loanMethod, split, order.amount);
  const splitHint = secondaryLoanHint(split, order.amount);
  return (
      <div className="flex flex-col gap-4">
        <OrderScreenHeader
          eyebrow="SIGNING · 签单确认"
          title="签单确认"
          badges={
            <>
              <Pill tone="green">已签单</Pill>
              <span className="font-mono text-[13px] text-muted-foreground">{orderNo}</span>
            </>
          }
          description="订单已成立并进入待登记审批，订单编号与财务订单已生成。"
          back={{ href: "/orders", label: "返回名册" }}
        />
        <SuccessBanner
          title={`签单确认已提交 · 订单编号 ${orderNo}`}
          description={
            <>
              订单已成立，状态更新为<strong className="font-semibold">待登记贷款合同审批</strong>；
              财务订单 {financeNo} 与政策快照已生成并锁定。跟单人 {order.owner || "未分配"} 将跟进银行审批。
            </>
          }
        >
          <Link href="/orders" className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong bg-card px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus">
            返回名册
          </Link>
          <Link
            href={nextHref ?? `/orders/${order.key}/approval`}
            className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            {nextLabel}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </SuccessBanner>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={1} title="签单结果" hint="只读 · 提交后锁定" />
              <InfoGrid
                columns={3}
                items={[
                  { label: "订单编号", value: <span className="font-mono">{orderNo}</span> },
                  { label: "签单日期", value: signDate || "未登记" },
                  { label: "主贷人", value: order.clientName },
                  { label: "物业地址", value: propertyAddress || "—", full: true },
                  { label: "签单机构", value: `${order.bankShort || "未登记"}${order.branch ? ` · ${order.branch}` : ""}` },
                  {
                    label: "申请商贷",
                    value: `${formatWan(commercialAmount)} 万`,
                    hint: splitHint || undefined,
                  },
                  { label: "成本金额", value: costIncurred ? `${formatMoney(costValue)} 元` : "无支出" },
                ]}
              />
              <div className="rounded-[8px] border border-border bg-surface-raised p-3 text-[12px] text-muted-foreground">
                物业地址：{propertyAddress || "—"}
                <br />
                签单地址：{address}
                <br />
                监管：{supervision}
                {supervision === "纯监管" || supervision === "带押过户" ? ` · ${agency === "其他机构" ? otherAgency : agency}` : ""}
              </div>
            </div>
          </OrderPanel>
          <aside className="flex flex-col gap-3.5">
            <RailCard title="财务与政策">
              <div className="space-y-2 text-[12px]">
                <p className="flex justify-between gap-2">
                  <span className="text-muted-foreground">财务订单</span>
                  <span className="font-mono font-semibold text-foreground">{financeNo}</span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="text-muted-foreground">政策快照</span>
                  <span className="font-semibold text-foreground">签单时已锁定</span>
                </p>
                <p className="flex justify-between gap-2">
                  <span className="text-muted-foreground">锁定状态</span>
                  <span className="font-semibold text-pill-green-ink">已锁定</span>
                </p>
                <div className="border-t border-divider-users pt-2">
                  <SalesPolicyTags
                    detail={order.salesPolicyDetail}
                    fallback={order.salesPolicy}
                    hint="已锁定"
                  />
                </div>
              </div>
            </RailCard>
            <WarningBanner>订单编号已锁定；如需更正签单信息，请联系跟单主管走变更流程。</WarningBanner>
          </aside>
        </div>
      </div>
  );
}
