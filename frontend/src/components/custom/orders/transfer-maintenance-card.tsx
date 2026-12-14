"use client";

import { useEffect, useId, useState } from "react";
import { ArrowLeftRight, ClipboardList, FileText, Lock } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Input } from "@/components/custom/form-controls";
import { AttachmentPreviewDialog } from "@/components/custom/orders/attachment-preview";
import { OrderPanel, Pill } from "@/components/custom/orders/order-ui";
import { TransferSlotTile } from "@/components/custom/orders/transfer-maintenance-slot";
import { useToast } from "@/components/custom/toast";
import { ApiError } from "@/lib/api-client";
import { todayISO } from "@/lib/date";
import {
  deleteAttachmentRequest,
  saveTransferMaintenanceRequest,
  uploadAttachmentRequest,
} from "@/lib/orders/api";
import { validateAttachmentFile } from "@/lib/orders/attachments";
import { canPerform } from "@/lib/orders/lifecycle";
import { messageForError } from "@/lib/orders/submission";
import {
  TRANSFER_MAINTENANCE_GROUPS,
  buildTransferMaintenance,
  effectiveTransferDate,
  findViewGroup,
  isTransferGroupDirty,
  maintenanceState,
  serverGroup,
  toSaveDate,
  transferDateError,
  type TransferDateDrafts,
  type TransferGroupDefinition,
  type TransferSlotDefinition,
} from "@/lib/orders/transfer-maintenance";
import type {
  MaintenanceState,
  Order,
  OrderAttachment,
  TransferGroupKey,
  TransferMaintenance,
} from "@/lib/orders/types";
import { cn } from "@/lib/utils";

export const TRANSFER_STATE_LABELS: Record<MaintenanceState, string> = {
  done: "已维护",
  partial: "待补齐",
  none: "未维护",
};

const STATE_TONES: Record<MaintenanceState, "green" | "amber" | "grey"> = {
  done: "green",
  partial: "amber",
  none: "grey",
};

const GROUP_ICONS: Record<TransferGroupKey, typeof FileText> = {
  transfer: ArrowLeftRight,
  certificate: FileText,
  release: Lock,
};

type TransferMaintenanceCardProps = {
  order: Order;
  /** 上传/移除/保存后重新拉取订单详情（FE-01：由父级并发取数，本卡片只触发刷新）。 */
  onRefresh: () => Promise<Order | undefined>;
  /** 只读展示：阶段可维护也强制不可编辑（详情页「查看过户资料」用）。 */
  readOnly?: boolean;
  /** 嵌入弹层：不套 OrderPanel、不渲染卡片自带标题/说明，只渲染三组内容。 */
  embedded?: boolean;
  /** 未保存日期草稿变化时通知父级（弹层关闭前确认用）。 */
  onDirtyChange?: (dirty: boolean) => void;
  /** 编辑态「已维护 n/3」变化时通知父级（弹层头部计数与组内 pill 同口径）。 */
  onMaintainedCountChange?: (count: number) => void;
};

/**
 * 026 放款页「过户资料维护」卡片（设计稿 Disbursement.dc.html 548–680 行）。
 * - 三组选填、互不影响、独立保存；不参与放款校验，放款后仍可补充。
 * - 状态与设计稿 JS 一致：done = 日期 + 该组至少一份材料；partial 只其一；none 都空。
 * - 读数据统一走 `buildTransferMaintenance`：文件位/日期/保存时间/维护人均取服务端快照，
 *   本地只保存「未保存的日期草稿」用于编辑态（026 §4.2/§4.3）。
 */
export function TransferMaintenanceCard({
  order,
  onRefresh,
  readOnly = false,
  embedded = false,
  onDirtyChange,
  onMaintainedCountChange,
}: TransferMaintenanceCardProps) {
  const { toast } = useToast();
  const idPrefix = useId();
  // 只记录用户编辑过的组；未编辑组始终取服务端值，避免旧快照被当成草稿覆盖他人保存（H1）。
  const [dates, setDates] = useState<TransferDateDrafts>({});
  // 保存接口返回的服务端快照：在 onRefresh 落地前先用它渲染，订单 props 刷新后自动让位。
  const [savedSnapshot, setSavedSnapshot] = useState<{
    base: Order["transferMaintenance"];
    value: TransferMaintenance;
  } | null>(null);
  const [dateErrors, setDateErrors] = useState<Partial<Record<TransferGroupKey, string>>>({});
  const [savingGroup, setSavingGroup] = useState<TransferGroupKey | null>(null);
  const [busySlot, setBusySlot] = useState<string | null>(null);
  const [preview, setPreview] = useState<OrderAttachment | null>(null);

  const canEdit = !readOnly && canPerform(order, "maintain_transfer");
  const orderId = order.id;
  const server =
    savedSnapshot && savedSnapshot.base === order.transferMaintenance
      ? savedSnapshot.value
      : order.transferMaintenance;
  const view = buildTransferMaintenance(server, dates);
  const groupDirty = (key: TransferGroupKey) => isTransferGroupDirty(server, key, dates);
  const dirty = TRANSFER_MAINTENANCE_GROUPS.some((definition) => groupDirty(definition.key));

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    onMaintainedCountChange?.(view.maintainedCount);
  }, [view.maintainedCount, onMaintainedCountChange]);

  /**
   * 写入成功后刷新详情；`useOrderDetail.refresh` 失败时返回 undefined（不抛错），
   * 必须显式提示，否则界面停在旧数据上却没有任何反馈（M1）。
   */
  async function refreshAfterChange(doneLabel: string) {
    const updated = await onRefresh();
    if (updated === undefined) {
      toast({ title: `${doneLabel}，但页面刷新失败，请手动刷新`, variant: "error" });
    }
  }

  async function saveGroup(definition: TransferGroupDefinition) {
    if (!canEdit || savingGroup || orderId === undefined) return;
    const date = effectiveTransferDate(server, definition.key, dates);
    const error = transferDateError(date);
    if (error) {
      setDateErrors((current) => ({ ...current, [definition.key]: error }));
      return;
    }
    const serverDate = serverGroup(server, definition.key)?.date ?? "";
    setSavingGroup(definition.key);
    try {
      const snapshot = await saveTransferMaintenanceRequest(orderId, definition.key, {
        date: toSaveDate(date),
      });
      setSavedSnapshot({ base: order.transferMaintenance, value: snapshot });
      // 保存期间用户又改了该组日期时保留新草稿，不被回包覆盖（L3）。
      setDates((current) => {
        const submitted = current[definition.key] ?? serverDate;
        if (submitted !== date || !(definition.key in current)) return current;
        const next = { ...current };
        delete next[definition.key];
        return next;
      });
      setDateErrors((current) => ({ ...current, [definition.key]: "" }));
      toast({ title: `${definition.name}已保存`, description: "日期已更新，不影响订单流转与归档。" });
      await refreshAfterChange("已保存");
    } catch (cause) {
      const fieldError =
        cause instanceof ApiError ? cause.fieldErrors?.date : undefined;
      if (cause instanceof ApiError && fieldError) {
        // 42245：服务端日期越界，中文 message 落到该组日期字段。
        setDateErrors((current) => ({ ...current, [definition.key]: fieldError }));
        toast({ title: cause.message, variant: "error" });
      } else {
        toast({ title: messageForError(cause), variant: "error" });
      }
    } finally {
      setSavingGroup(null);
    }
  }

  async function uploadFile(
    definition: TransferGroupDefinition,
    slot: TransferSlotDefinition,
    file: File | undefined,
    input: HTMLInputElement | null,
  ) {
    if (!file || !canEdit || busySlot || orderId === undefined) return;
    const error = validateAttachmentFile(file);
    if (error) {
      toast({ title: error, variant: "error" });
      if (input) input.value = "";
      return;
    }
    setBusySlot(`${definition.key}:${slot.category}`);
    try {
      await uploadAttachmentRequest(orderId, file, "disbursed", slot.category);
      toast({ title: `${slot.ariaLabel}已上传`, description: `${file.name} · ${definition.name}` });
      await refreshAfterChange("已上传");
    } catch (cause) {
      toast({ title: messageForError(cause), variant: "error" });
      // 42246：该资料位已被占用（历史数据或他人已上传），刷新让已有文件立即可见可移除。
      if (cause instanceof ApiError && cause.status === 409) {
        await refreshAfterChange("资料位已存在");
      }
    } finally {
      setBusySlot(null);
      if (input) input.value = "";
    }
  }

  async function removeFile(slot: TransferSlotDefinition, attachment: OrderAttachment) {
    if (!canEdit || busySlot || orderId === undefined) return;
    setBusySlot(`remove:${attachment.id}`);
    try {
      await deleteAttachmentRequest(orderId, attachment.id);
      toast({ title: `${slot.ariaLabel}已移除`, description: attachment.fileName });
      await refreshAfterChange("已移除");
    } catch (cause) {
      toast({ title: messageForError(cause), variant: "error" });
    } finally {
      setBusySlot(null);
    }
  }

  const groups = (
    <div className="flex flex-col gap-[10px]">
      {TRANSFER_MAINTENANCE_GROUPS.map((definition) => {
        const group = findViewGroup(view, definition.key);
        const groupIsDirty = groupDirty(definition.key);
        const state = maintenanceState(
          group.date,
          definition.slots.map((slot) => group.slots[slot.category]),
        );
        return (
          <GroupCard
            key={definition.key}
            definition={definition}
            state={state}
            date={effectiveTransferDate(server, definition.key, dates)}
            canEdit={canEdit}
            saving={savingGroup === definition.key}
            savingAny={savingGroup !== null}
            dateError={dateErrors[definition.key] || undefined}
            meta={
              groupIsDirty
                ? { text: "有未保存修改", dirty: true }
                : group.savedAt
                  ? {
                      text: `最近维护 ${group.savedByName} · ${group.savedAt}`,
                      dirty: false,
                    }
                  : { text: "尚未维护", dirty: false }
            }
            idPrefix={idPrefix}
            busySlot={busySlot}
            groupSlots={definition.slots.map((slot) => ({
              slot,
              attachment: group.slots[slot.category],
            }))}
            onDateChange={(value) => {
              const serverDate = serverGroup(server, definition.key)?.date ?? "";
              setDates((current) => {
                const next = { ...current };
                // 改回与服务端一致时丢弃草稿，避免“未编辑却被判脏”（H1）。
                if (value === serverDate) delete next[definition.key];
                else next[definition.key] = value;
                return next;
              });
              if (dateErrors[definition.key]) {
                setDateErrors((current) => ({ ...current, [definition.key]: "" }));
              }
            }}
            onSave={() => void saveGroup(definition)}
            onUpload={(slot, file, input) => void uploadFile(definition, slot, file, input)}
            onRemove={(slot, attachment) => void removeFile(slot, attachment)}
            onPreview={setPreview}
          />
        );
      })}
    </div>
  );

  const previewDialog = (
    <AttachmentPreviewDialog
      item={preview}
      open={Boolean(preview)}
      onOpenChange={(open) => {
        if (!open) setPreview(null);
      }}
    />
  );

  if (embedded) {
    // 详情页弹层：标题与说明由 OverlayPanel 承载，卡片只提供三组内容（026 §4）。
    return (
      <>
        {groups}
        {previewDialog}
      </>
    );
  }

  return (
    <OrderPanel bodyClassName="px-[18px] py-[15px]">
      <div className="flex flex-col gap-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex size-[18px] shrink-0 items-center justify-center rounded-[6px] bg-primary-soft text-primary-text">
            <ClipboardList aria-hidden="true" className="size-[11px]" />
          </span>
          <h2 className="text-[13px] font-semibold text-foreground">过户资料维护</h2>
          <span className="inline-flex h-[18px] items-center rounded-full border border-border bg-surface-raised px-[7px] text-[12px] font-medium whitespace-nowrap text-muted-foreground">
            选填
          </span>
          <span className="ml-auto text-[12px] font-medium text-muted-foreground">
            已维护 {view.maintainedCount}/3 · 独立保存
          </span>
        </div>

        <p className="text-[12px] leading-[1.55] text-muted-foreground">
          过户、新产证、撤押信息均为选填维护项：不填写不影响放款登记、订单流转与归档，放款登记后仍可继续补充。支持 JPG /
          PNG / WebP / PDF，单文件不超过 50MB。
        </p>

        {!canEdit ? (
          <p className="text-[12px] leading-[1.5] text-muted-foreground">
            当前订单阶段不可编辑，过户资料仅供查看。
          </p>
        ) : null}

        {groups}
      </div>
      {previewDialog}
    </OrderPanel>
  );
}

function GroupCard({
  definition,
  state,
  date,
  canEdit,
  saving,
  savingAny,
  dateError,
  meta,
  idPrefix,
  busySlot,
  groupSlots,
  onDateChange,
  onSave,
  onUpload,
  onRemove,
  onPreview,
}: {
  definition: TransferGroupDefinition;
  state: MaintenanceState;
  date: string;
  canEdit: boolean;
  saving: boolean;
  /** 任一组保存中：其余组的「保存」一并禁用，避免点击被静默丢弃（L2）。 */
  savingAny: boolean;
  dateError?: string;
  meta: { text: string; dirty: boolean };
  idPrefix: string;
  busySlot: string | null;
  groupSlots: ReadonlyArray<{
    slot: TransferSlotDefinition;
    attachment: OrderAttachment | undefined;
  }>;
  onDateChange: (value: string) => void;
  onSave: () => void;
  onUpload: (slot: TransferSlotDefinition, file: File | undefined, input: HTMLInputElement | null) => void;
  onRemove: (slot: TransferSlotDefinition, attachment: OrderAttachment) => void;
  onPreview: (attachment: OrderAttachment) => void;
}) {
  const GroupIcon = GROUP_ICONS[definition.key];
  const dateId = `${idPrefix}-${definition.key}-date`;
  const dateErrorId = `${dateId}-error`;
  return (
    <section
      aria-label={definition.name}
      className="overflow-hidden rounded-[8px] border border-border bg-card"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-divider-soft bg-surface-group px-3 py-[9px]">
        <span className="flex size-[22px] shrink-0 items-center justify-center rounded-[6px] bg-primary-soft text-primary-text">
          <GroupIcon aria-hidden="true" className="size-[13px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] leading-[1.35] font-semibold text-foreground">{definition.name}</p>
          <p className="text-[12px] leading-[1.35] text-muted-foreground">{definition.subtitle}</p>
        </div>
        <Pill tone={STATE_TONES[state]} className="ml-auto h-5 px-[7px] text-[12px]">
          {TRANSFER_STATE_LABELS[state]}
        </Pill>
        {canEdit ? (
          <ActionButton
            variant="secondary"
            size="xs"
            onClick={onSave}
            disabled={saving || savingAny}
            aria-label={`保存${definition.name}`}
            className="h-[26px] px-[9px] text-[12px]"
          >
            {saving ? "保存中…" : "保存"}
          </ActionButton>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 px-3 py-[10px] sm:grid-cols-[196px_minmax(0,1fr)] sm:items-stretch">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={dateId} className="text-[12px] font-medium text-muted-foreground">
            {definition.dateLabel}
          </label>
          <Input
            id={dateId}
            type="date"
            value={date}
            max={todayISO()}
            disabled={!canEdit}
            aria-invalid={Boolean(dateError)}
            aria-describedby={dateError ? dateErrorId : undefined}
            onChange={(event) => onDateChange(event.target.value)}
            className="h-9 px-[10px] text-[13px]"
          />
          {dateError ? (
            <p id={dateErrorId} role="alert" className="text-[12px] leading-[1.4] text-destructive">
              {dateError}
            </p>
          ) : null}
        </div>

        <div
          className={cn(
            "grid min-w-0 gap-2",
            definition.slots.length > 1 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1",
          )}
        >
          {groupSlots.map(({ slot, attachment }) => (
            <TransferSlotTile
              key={slot.category}
              definition={definition}
              slot={slot}
              attachment={attachment}
              canEdit={canEdit}
              busy={busySlot === `${definition.key}:${slot.category}`}
              removing={attachment ? busySlot === `remove:${attachment.id}` : false}
              disabled={Boolean(busySlot)}
              idPrefix={idPrefix}
              onUpload={onUpload}
              onRemove={onRemove}
              onPreview={onPreview}
            />
          ))}
        </div>
      </div>

      <p
        className={cn(
          "px-3 pb-[9px] text-[12px] leading-[1.45]",
          meta.dirty ? "text-pill-amber-ink dark:text-pill-amber-ink" : "text-muted-foreground",
        )}
      >
        {meta.text}
      </p>
    </section>
  );
}
