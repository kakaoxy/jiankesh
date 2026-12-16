"use client";

import { useState } from "react";
import { Info, Lock } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OrderPanel, Pill } from "@/components/custom/orders/order-ui";
import { SalesAllocationDialog } from "@/components/custom/orders/sales-allocation-dialog";
import {
  formatContributionPercent,
  salesAllocationEditBlock,
} from "@/lib/orders/sales-allocation";
import type { Order, SalesAllocation } from "@/lib/orders/types";

/** 后端分配模型始终给报单人；仅在没有该字段的历史/演示数据时用销售人字段做只读兜底。 */
function allocationsOf(order: Order): SalesAllocation[] {
  if (order.salesAllocations?.length) return order.salesAllocations;
  if (!order.salesId && !order.sales) return [];
  return [
    {
      salesId: order.salesId ?? 0,
      salesName: order.sales || "—",
      role: "primary",
      contributionPercent: "100.00",
    },
  ];
}

function PersonRow({
  allocation,
  currentUserId,
}: {
  allocation: SalesAllocation;
  currentUserId?: number;
}) {
  const isSecondary = allocation.role === "secondary";
  const isSelf = Boolean(currentUserId && allocation.salesId === currentUserId);
  return (
    <div className="flex items-center gap-3 border-b border-divider-users px-3.5 py-3 last:border-b-0">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-semibold text-primary-text">
        {allocation.salesName.slice(0, 1) || "—"}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-foreground">
          {allocation.salesName || "—"}
          <Pill tone={isSecondary ? "blue" : "grey"} dot={false}>
            {isSecondary ? `第二销售人${isSelf ? " · 我" : ""}` : "报单人"}
          </Pill>
        </div>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          {isSecondary ? "贡献比例用于销售人绩效提成计算基数" : "自动取得剩余比例"}
        </p>
      </div>
      <span className="shrink-0 text-[18px] font-semibold text-foreground tabular-nums">
        {formatContributionPercent(allocation.contributionPercent)}%
      </span>
    </div>
  );
}

/**
 * 按揭订单的销售人分配卡片。财务可按权限维护第二销售人，其余角色只读。
 * 比例由后端统一计算并下发；编辑弹层只做保存前预览。
 */
export function SalesAllocationCard({
  order,
  canManage,
  currentUserId,
  onUpdated,
}: {
  order: Order;
  canManage: boolean;
  currentUserId?: number;
  onUpdated: () => void | Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const allocations = allocationsOf(order);
  const secondary = allocations.find((item) => item.role === "secondary");
  const primary = allocations.find((item) => item.role === "primary");
  const primaryName = primary?.salesName ?? order.sales ?? "报单人";
  const editBlock = salesAllocationEditBlock(order, canManage);
  const editable = editBlock === null;
  const locked = Boolean(order.salesContributionLockedAt);
  const hasSecond = Boolean(secondary);

  if (!order.orderNo) return null;

  const statusLabel = locked
    ? "已锁定 · 只读"
    : canManage && editable
      ? "财务维护"
      : "只读";

  return (
    <>
      <OrderPanel
        title="销售人分配"
        hint="报单人自动取得剩余比例"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={locked ? "grey" : canManage && editable ? "amber" : "blue"} dot={false}>
              {statusLabel}
            </Pill>
            {editable ? (
              <ActionButton variant="secondary" size="xs" onClick={() => setEditing(true)}>
                {hasSecond ? "修改分配" : "添加第二销售人"}
              </ActionButton>
            ) : null}
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
            <Pill tone="green" dot={false}>
              合计 100%
            </Pill>
            <span>{hasSecond ? "两名销售人，报单人自动取得剩余比例" : "未添加第二销售人，仅报单人"}</span>
          </div>
          <div className="overflow-hidden rounded-[8px] border border-border bg-surface-group">
            {allocations.map((allocation) => (
              <PersonRow
                key={`${allocation.role}-${allocation.salesId}`}
                allocation={allocation}
                currentUserId={currentUserId}
              />
            ))}
          </div>
          <p className="flex items-start gap-1.5 rounded-[8px] border border-border bg-surface-group px-3 py-2.5 text-[12px] leading-[1.7] text-muted-foreground">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-semibold text-foreground">只影响销售人绩效提成的计算基数。</span>
              按贡献比例分摊商贷金额；不改变财务订单应收应付、销售政策返佣、银行结算及其他角色佣金。
            </span>
          </p>
          {locked ? (
            <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <Lock aria-hidden="true" className="size-3.5" />
              锁定于 {order.salesContributionLockedAt} · 随绩效月度锁定，任何角色不可修改
            </p>
          ) : null}
          {canManage && editBlock && !locked ? (
            <p className="text-[12px] text-muted-foreground">{editBlock}</p>
          ) : null}
        </div>
      </OrderPanel>

      {/* 保存/清除返回 409 后会刷新订单：一旦锁定、取消或权限变化导致不可维护，立即收起弹层（原因由 toast 提示）。 */}
      {editing && editable ? (
        <SalesAllocationDialog
          order={order}
          primaryName={primaryName}
          secondary={secondary}
          onClose={() => setEditing(false)}
          onUpdated={onUpdated}
        />
      ) : null}
    </>
  );
}
