"use client";

import { useRef, useState } from "react";
import { Upload, X } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { RailCard } from "@/components/custom/orders/order-ui";
import { useToast } from "@/components/custom/toast";
import { uploadAttachmentRequest } from "@/lib/orders/api";
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_CATEGORY_LABELS,
  ATTACHMENT_STAGE_LABELS,
  ATTACHMENT_STAGES,
  attachmentCategoryLabel,
  formatAttachmentSize,
  validateAttachmentFile,
} from "@/lib/orders/attachments";
import type { AttachmentStage, Order, OrderAttachment } from "@/lib/orders/types";
import { AttachmentFileRow, AttachmentPreviewDialog } from "@/components/custom/orders/attachment-preview";
import { cn } from "@/lib/utils";

export type AttachmentSlot = {
  stage: AttachmentStage;
  category: string;
};

export type PendingAttachment = {
  id: string;
  stage: AttachmentStage;
  category: string;
  file: File;
};

type SlotGroup = {
  title?: string;
  slots: readonly AttachmentSlot[];
};

function slotKey(slot: AttachmentSlot) {
  return `${slot.stage}-${slot.category}`;
}

function PendingRow({
  item,
  onRemove,
}: {
  item: PendingAttachment;
  onRemove: (id: string) => void;
}) {
  return (
    <li className="flex items-center justify-between gap-2 rounded-[6px] bg-surface-raised px-2 py-1.5">
      <span className="min-w-0">
        <span className="block truncate text-[12px] text-foreground" title={item.file.name}>
          {item.file.name}
        </span>
        <span className="mt-0.5 block text-[12px] text-muted-foreground">
          {attachmentCategoryLabel(item.category)} · {formatAttachmentSize(item.file.size)} · 待随报单上传
        </span>
      </span>
      <button
        type="button"
        onClick={() => onRemove(item.id)}
        aria-label={`移除 ${item.file.name}`}
        className="rounded-[6px] p-1 text-muted-foreground hover:bg-secondary hover:text-destructive focus-visible:outline-2 focus-visible:outline-primary-focus"
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </li>
  );
}

function SlotCard({
  slot,
  attachments,
  pending,
  canUpload,
  orderId,
  onPickPending,
  onRemovePending,
  onUploaded,
}: {
  slot: AttachmentSlot;
  attachments: OrderAttachment[];
  pending: PendingAttachment[];
  canUpload: boolean;
  orderId?: number;
  onPickPending?: (slot: AttachmentSlot, file: File) => void;
  onRemovePending?: (id: string) => void;
  onUploaded?: () => void | Promise<void>;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const pendingMode = Boolean(onPickPending);
  const key = slotKey(slot);
  const categoryLabel = ATTACHMENT_CATEGORY_LABELS[slot.category] ?? slot.category;
  const total = attachments.length + pending.length;
  const canPick = canUpload && (pendingMode || (orderId !== undefined && onUploaded !== undefined));

  async function handleFile(file: File | undefined) {
    if (!file || !canPick) return;
    const error = validateAttachmentFile(file);
    if (error) {
      toast({ title: error, variant: "error" });
      return;
    }
    if (pendingMode) {
      onPickPending?.(slot, file);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    if (orderId === undefined) return;
    setUploading(true);
    try {
      await uploadAttachmentRequest(orderId, file, slot.stage, slot.category);
      toast({
        title: "资料已上传",
        description: `${file.name} · ${ATTACHMENT_STAGE_LABELS[slot.stage]} · ${categoryLabel}`,
      });
      try {
        await onUploaded?.();
      } catch {
        // 上传已成功，刷新失败不能报成“上传失败”，否则会被重复上传。
        toast({ title: "已上传，但列表刷新失败，请刷新页面", variant: "error" });
      }
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "附件上传失败", variant: "error" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className={cn("flex min-w-0 flex-col rounded-[8px] border bg-card p-2.5", total ? "border-border" : "border-dashed border-border")}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[12px] font-semibold text-foreground">
          {categoryLabel}
          {total > 0 ? <span className="ml-1 font-normal text-muted-foreground">{total} 份</span> : null}
        </p>
        {canPick ? (
          <>
            <input
              ref={fileRef}
              id={`attachment-slot-${key}`}
              type="file"
              accept={ATTACHMENT_ACCEPT}
              className="hidden"
              aria-label={`上传${categoryLabel}`}
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
            <ActionButton
              size="xs"
              variant="secondary"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="shrink-0"
            >
              <Upload aria-hidden="true" />
              {uploading ? "上传中…" : "上传"}
            </ActionButton>
          </>
        ) : null}
      </div>

      {pending.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {pending.map((item) => (
            <PendingRow key={item.id} item={item} onRemove={onRemovePending ?? (() => undefined)} />
          ))}
        </ul>
      ) : null}

      {attachments.length > 0 ? (
        <ul className="mt-2 divide-y divide-border rounded-[6px] border border-border bg-surface-raised px-1 py-0.5">
          {attachments.map((item) => (
            <AttachmentRowWithPreview key={item.id} item={item} />
          ))}
        </ul>
      ) : null}

      {total === 0 ? (
        <p className="mt-1.5 text-[12px] text-text-faint">{canPick ? "未上传，可在此补充" : "未上传"}</p>
      ) : null}
    </div>
  );
}

function AttachmentRowWithPreview({ item }: { item: OrderAttachment }) {
  const [preview, setPreview] = useState<OrderAttachment | null>(null);
  return (
    <>
      <AttachmentFileRow item={item} onPreview={setPreview} />
      <AttachmentPreviewDialog
        item={preview}
        open={Boolean(preview)}
        onOpenChange={(next) => {
          if (!next) setPreview(null);
        }}
      />
    </>
  );
}

export function OrderAttachmentSlots({
  orderId,
  attachments = [],
  groups,
  canUpload,
  pending = [],
  onPickPending,
  onRemovePending,
  onUploaded,
  hint,
}: {
  orderId?: number;
  attachments?: OrderAttachment[];
  groups: readonly SlotGroup[];
  canUpload: boolean;
  pending?: PendingAttachment[];
  onPickPending?: (slot: AttachmentSlot, file: File) => void;
  onRemovePending?: (id: string) => void;
  onUploaded?: () => void | Promise<void>;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      {groups.map((group, index) => (
        <section key={group.title ?? index} className="flex flex-col gap-2">
          {group.title ? (
            <p className="text-[12px] font-medium tracking-[0.06em] text-muted-foreground">{group.title}</p>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            {group.slots.map((slot) => (
              <SlotCard
                key={slotKey(slot)}
                slot={slot}
                attachments={attachments.filter(
                  (item) => item.stage === slot.stage && item.category === slot.category,
                )}
                pending={pending.filter(
                  (item) => item.stage === slot.stage && item.category === slot.category,
                )}
                canUpload={canUpload}
                orderId={orderId}
                onPickPending={onPickPending}
                onRemovePending={onRemovePending}
                onUploaded={onUploaded}
              />
            ))}
          </div>
        </section>
      ))}
      {hint ? <p className="text-[12px] leading-[1.55] text-text-faint">{hint}</p> : null}
    </div>
  );
}

export function OrderAttachmentsRail({
  order,
  title = "资料",
  className,
}: {
  order: Order;
  title?: string;
  className?: string;
}) {
  const attachments = order.attachments ?? [];
  const [preview, setPreview] = useState<OrderAttachment | null>(null);
  const stages = [...ATTACHMENT_STAGES, "done", "unknown"] as AttachmentStage[];

  return (
    <>
      <RailCard title={title} className={className} action={<span>{attachments.length} 份</span>}>
        {attachments.length === 0 ? (
          <p className="rounded-[6px] border border-dashed border-border px-2 py-3 text-center text-[12px] text-text-faint">
            暂无资料
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {stages.map((stage) => {
              const items = attachments.filter((item) => item.stage === stage);
              if (items.length === 0) return null;
              return (
                <div key={stage}>
                  <p className="mb-1 flex items-center justify-between gap-2 text-[12px] font-medium text-muted-foreground">
                    <span>{ATTACHMENT_STAGE_LABELS[stage]}</span>
                    <span className="text-text-faint">{items.length}</span>
                  </p>
                  <ul className="divide-y divide-border rounded-[6px] border border-border bg-surface-raised px-1 py-0.5">
                    {items.map((item) => (
                      <AttachmentFileRow key={item.id} item={item} onPreview={setPreview} showCategory />
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-2 text-[12px] leading-[1.5] text-text-faint">图片悬停可快速预览；所有文件支持预览与下载。</p>
      </RailCard>
      <AttachmentPreviewDialog
        item={preview}
        open={Boolean(preview)}
        onOpenChange={(next) => {
          if (!next) setPreview(null);
        }}
      />
    </>
  );
}
