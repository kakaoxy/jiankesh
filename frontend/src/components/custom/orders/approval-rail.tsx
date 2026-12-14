"use client";

import { KV, RailCard, WarningBanner } from "@/components/custom/orders/order-ui";
import { OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { SalesPolicyTags } from "@/components/custom/orders/sales-policy-tags";
import {
  formatMoney,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  salesPolicyRebate,
  secondaryLoanHint,
} from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";

export function ApprovalRail({ order, defaultBank }: { order: Order; defaultBank: string }) {
  const rebate = salesPolicyRebate(order.salesPolicyDetail);
  const appliedSplit = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  const appliedCommercial = primaryLoanAmount(order.loanMethod, appliedSplit, order.amount);
  const appliedHint = secondaryLoanHint(appliedSplit, order.amount);
  return (
        <aside className="flex min-w-0 flex-col gap-3.5">
          <RailCard title="订单摘要">
            <div className="space-y-0">
              <KV label="订单编号">
                <span className="font-mono">{order.orderNo}</span>
              </KV>
              <KV label="主贷人">{order.clientName}{order.loanCount ? ` · ${order.loanCount}` : ""}</KV>
              <KV label="物业地址">{order.propertyAddress || "—"}</KV>
              <KV label="签单机构">{defaultBank || "未登记"}</KV>
              <KV label="申请商贷">
                {formatWan(appliedCommercial)} 万
                {appliedHint ? (
                  <span className="block text-[12px] font-normal text-muted-foreground">
                    {appliedHint}
                  </span>
                ) : null}
              </KV>
              <KV label="签单日期">{order.signDate || "未登记"}</KV>
              <KV label="跟单人">{order.owner || "未分配"}</KV>
              <KV label="业务确认">
                {order.businessConfirm === "confirmed" ? <span className="text-pill-green-ink">已确认</span> : order.businessConfirm === "rejected" ? <span className="text-primary-text">已驳回</span> : <span className="text-pill-amber-ink">待确认</span>}
              </KV>
            </div>
          </RailCard>

          <RailCard title="提交后影响">
            <ol className="space-y-2.5 text-[12px] leading-[1.5] text-muted-foreground">
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                按审批结果更新订单状态（通过 → 贷款合同审批通过；未通过 → 订单保留、金额记 0），销售端即时可见。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                销售端可复核实际审批金额、放款条件、成本与对接经纪人。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                放款登记不受业务确认限制，可继续登记放款。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                归档、结算与绩效在业务确认完成前保持锁定。
              </li>
            </ol>
          </RailCard>

          <RailCard title="政策与返佣">
            <div className="space-y-0">
              <KV label="政策快照">{order.salesPolicy ? "签单时已锁定" : "未锁定"}</KV>
              <div className="border-b border-divider-users/70 py-[7px]">
                <SalesPolicyTags
                  detail={order.salesPolicyDetail}
                  fallback={order.salesPolicy}
                  hint={order.salesPolicyDetail ? "签单预估" : undefined}
                />
              </div>
              <KV label="销售政策合计">{rebate === null ? "—" : `${formatMoney(rebate)} 元`}</KV>
              <KV label="预计返佣">{rebate === null ? "—" : `${formatMoney(rebate)} 元`}</KV>
            </div>
            <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">预计返佣为签单政策预估，放款后按商贷放款额重算结算；最终以回款与归档为准。</p>
          </RailCard>

          <RailCard title="登记口径">
            <ul className="space-y-1.5 text-[12px] leading-[1.5] text-muted-foreground">
              <li>· 再次确认银行以批复主体为准，不一定是原签单支行。</li>
              <li>· 审批未通过金额记 0，订单保留，成本不清空。</li>
              <li>· 重新登记会覆盖最近一次审批记录，并保留操作日志。</li>
            </ul>
          </RailCard>

          <OrderAttachmentsRail order={order} />

          <WarningBanner>审批结果会写入订单流程，销售端可复核业务确认；系统不发送外部通知。</WarningBanner>
        </aside>
  );
}
