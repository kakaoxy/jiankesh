"use client";

import { useState } from "react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { TransferMaintenanceCard } from "@/components/custom/orders/transfer-maintenance-card";
import { canPerform } from "@/lib/orders/lifecycle";
import { buildTransferMaintenance, findViewGroup } from "@/lib/orders/transfer-maintenance";
import type { Order, TransferGroupKey } from "@/lib/orders/types";

const DATE_LABELS: Record<TransferGroupKey, string> = {
  transfer: "过户",
  certificate: "出产证",
  release: "撤押",
};

/**
 * 026 订单详情页「过户资料」入口 + 弹层维护。
 * - 入口放在「案件进度」面板审批信息之后：摘要（已维护 n/3 + 三日期）+ 按钮；
 * - 显示规则：可维护（`canUpdate` 且阶段 approval/disbursed）→「维护过户资料」；
 *   否则已到放款阶段（有审批或 stage ∈ approval/disbursed/done 且未取消）→「查看过户资料」；
 *   未通过审批前的阶段或已取消 → 不显示入口。
 * - 弹层内嵌 `TransferMaintenanceCard embedded`，保存/上传/移除走既有接口并调用详情页 refresh，
 *   因此入口摘要随服务端最新快照即时更新。
 */
export function TransferMaintenanceEntry({
  order,
  canUpdate,
  onRefresh,
}: {
  order: Order;
  canUpdate: boolean;
  onRefresh: () => Promise<Order | undefined>;
}) {
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  // 弹层打开期间以卡片上报的编辑态计数为准，避免头部与组内 pill 同屏矛盾（M2）。
  const [draftCount, setDraftCount] = useState<number | null>(null);

  const view = buildTransferMaintenance(order.transferMaintenance);
  const maintainedCount = draftCount ?? view.maintainedCount;
  const canEdit = canUpdate && canPerform(order, "maintain_transfer");
  const reachedDisbursement =
    order.stage !== "cancelled" &&
    (Boolean(order.approval) || ["approval", "disbursed", "done"].includes(order.stage));

  if (!canEdit && !reachedDisbursement) return null;

  const dateText = (key: TransferGroupKey) => findViewGroup(view, key).date || "—";

  function openPanel() {
    setDirty(false);
    setDraftCount(null);
    setOpen(true);
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setDirty(false);
      setDraftCount(null);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider-soft pt-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-foreground">
            过户资料
            <span className="text-[9.5px] font-medium text-muted-foreground">
              已维护 {maintainedCount}/3
            </span>
          </p>
          <p className="mt-1 text-[9.5px] leading-[1.5] text-muted-foreground">
            {DATE_LABELS.transfer} {dateText("transfer")} · {DATE_LABELS.certificate}{" "}
            {dateText("certificate")} · {DATE_LABELS.release} {dateText("release")}
          </p>
        </div>
        {canEdit ? (
          <ActionButton size="sm" onClick={openPanel}>
            维护过户资料
          </ActionButton>
        ) : (
          <ActionButton variant="secondary" size="sm" onClick={openPanel}>
            查看过户资料
          </ActionButton>
        )}
      </div>

      <OverlayPanel
        open={open}
        onOpenChange={handleOpenChange}
        title="过户资料维护"
        description={`已维护 ${maintainedCount}/3 · 独立保存，不参与放款校验。支持 JPG / PNG / WebP / PDF，单文件不超过 10MB。`}
        widthClassName="w-[min(860px,calc(100vw-32px))]"
        dirty={dirty}
        footer={(requestClose) => (
          <ActionButton variant="secondary" onClick={requestClose}>
            关闭
          </ActionButton>
        )}
      >
        <TransferMaintenanceCard
          order={order}
          onRefresh={onRefresh}
          embedded
          readOnly={!canEdit}
          onDirtyChange={setDirty}
          onMaintainedCountChange={setDraftCount}
        />
      </OverlayPanel>
    </>
  );
}
