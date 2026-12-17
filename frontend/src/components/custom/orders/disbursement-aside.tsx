"use client";

import { OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { KV, Pill, RailCard, WarningBanner } from "@/components/custom/orders/order-ui";
import { bankBranchLabel, CONFIRM_LABELS, CONFIRM_TONES, formatMoney, formatWan } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";

export function DisbursementAside({
  order,
  approvalCommercial,
  appliedCommercial,
  condition,
  financeNo,
  disbursed,
  pendingReassignment,
}: {
  order: Order;
  approvalCommercial: number;
  appliedCommercial: number;
  condition: string | undefined;
  financeNo: string;
  disbursed: boolean;
  pendingReassignment: boolean;
}) {
  const confirm = order.businessConfirm ?? "pending";
  const confirmInfo = CONFIRM_LABELS[confirm];

  return (
    <aside className="flex min-w-0 flex-col gap-3.5">
      <RailCard title="订单摘要">
        <div className="space-y-0">
          <KV label="订单编号">
            <span className="font-mono">{order.orderNo}</span>
          </KV>
          <KV label="主贷人">{order.clientName}{order.loanCount ? ` · ${order.loanCount}` : ""}</KV>
          <KV label="物业地址">{order.propertyAddress || "—"}</KV>
          <KV label="签单机构">{bankBranchLabel(order.bankShort, order.branch) || "未登记"}</KV>
          <KV label="申请 / 审批商贷">
            {formatWan(appliedCommercial)} / {formatWan(approvalCommercial)} 万
          </KV>
          <KV label="放款条件">{condition ?? "—"}</KV>
          <KV label="财务订单">
            <span className="font-mono">{financeNo}</span>
          </KV>
          <KV label="放款状态">
            {disbursed ? (
              <span className="text-pill-green-ink">已登记 · {order.disbursement?.date ?? "—"}</span>
            ) : (
              <span className="text-pill-amber-ink">{pendingReassignment ? "改派审批中" : "未登记"}</span>
            )}
          </KV>
        </div>
      </RailCard>

      <OrderAttachmentsRail order={order} />

      <RailCard title="业务确认待复核">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[12px] font-medium text-foreground">复核人 {order.sales}</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">实际审批商贷 {formatWan(approvalCommercial)} 万 · 成本 {formatMoney(order.costAmount ?? 0)} 元</p>
          </div>
          <Pill tone={CONFIRM_TONES[confirm]}>{confirmInfo}</Pill>
        </div>
        <p className="mt-2 text-[12px] leading-[1.55] text-muted-foreground">
          {confirm === "confirmed"
            ? "销售已确认，归档、结算与绩效已解锁。"
            : "未确认不阻塞放款，但会锁定归档、结算与绩效；可提醒销售复核。"}
        </p>
      </RailCard>

      <RailCard title="提交后影响">
        <ol className="space-y-2.5 text-[12px] leading-[1.5] text-muted-foreground">
          <li className="flex gap-2">
            <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
            订单状态更新为“已放款”，销售端“放款与完结”节点变为已完成。
          </li>
          <li className="flex gap-2">
            <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
            财务订单记录实际放款金额与日期，用于回款匹配。
          </li>
          <li className="flex gap-2">
            <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
            放款金额以银行回单为准，可与审批金额不一致；差额请在备注中说明并留存凭证。
          </li>
          <li className="flex gap-2">
            <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
            归档与结算仍取决于销售业务确认结果。
          </li>
          <li className="flex gap-2">
            <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
            过户资料 · 选填维护，独立保存，不参与放款校验。
          </li>
        </ol>
      </RailCard>

      <RailCard title="登记口径">
        <ul className="space-y-1.5 text-[12px] leading-[1.5] text-muted-foreground">
          <li>· 放款日期不得晚于今天，不得早于审批通过日期。</li>
          <li>· 金额以银行回单为准，精确到元，页面以万元展示；与审批金额不一致不阻断登记。</li>
          <li>· 收件收据放款必须在放款前核验收件编号。</li>
          <li>· 待审批的改派申请会阻塞放款登记；改派通过后需重新签单确认。</li>
        </ul>
      </RailCard>

      <WarningBanner>
        放款登记会写入订单与财务订单，并同步销售端；银行回单等附件可在本页放款资料上传。
      </WarningBanner>
    </aside>
  );
}
