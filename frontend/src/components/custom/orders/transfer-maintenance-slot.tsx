"use client";

import { useRef } from "react";
import { FileText, Image as ImageIcon, Upload, X } from "lucide-react";

import {
  ATTACHMENT_ACCEPT,
  formatAttachmentSize,
  isImageAttachment,
} from "@/lib/orders/attachments";
import {
  formatSavedAt,
  type TransferGroupDefinition,
  type TransferSlotDefinition,
} from "@/lib/orders/transfer-maintenance";
import type { OrderAttachment } from "@/lib/orders/types";

/** 026 过户资料维护：单个资料位（空态=上传入口，有文件=文件名/大小/上传人 + 移除）。 */
export function TransferSlotTile({
  definition,
  slot,
  attachment,
  canEdit,
  busy,
  removing,
  disabled,
  idPrefix,
  onUpload,
  onRemove,
  onPreview,
}: {
  definition: TransferGroupDefinition;
  slot: TransferSlotDefinition;
  attachment: OrderAttachment | undefined;
  canEdit: boolean;
  busy: boolean;
  removing: boolean;
  disabled: boolean;
  idPrefix: string;
  onUpload: (slot: TransferSlotDefinition, file: File | undefined, input: HTMLInputElement | null) => void;
  onRemove: (slot: TransferSlotDefinition, attachment: OrderAttachment) => void;
  onPreview: (attachment: OrderAttachment) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const inputId = `${idPrefix}-${definition.key}-${slot.category}`;
  const image = attachment ? isImageAttachment(attachment.contentType) : false;
  const TileIcon = attachment ? (image ? ImageIcon : FileText) : Upload;
  const sizeLabel = attachment ? formatAttachmentSize(attachment.sizeBytes) : "";
  const uploadedLabel = attachment?.uploadedAt ? `${formatSavedAt(attachment.uploadedAt)} 上传` : "";

  if (attachment) {
    // 已上传：整块可点/可聚焦预览（026 §4.4、§4.5），× 独立按钮用 stopPropagation 不触发预览。
    return (
      <div className="flex min-h-[52px] min-w-0 items-center gap-1 rounded-[8px] border border-border bg-card px-[9px] py-[7px] hover:border-primary-border">
        <button
          type="button"
          onClick={() => onPreview(attachment)}
          aria-label={`预览${slot.ariaLabel}`}
          className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
        >
          <span className="flex size-[26px] shrink-0 items-center justify-center rounded-[6px] border border-primary-border bg-primary-soft text-primary-text">
            <TileIcon aria-hidden="true" className="size-[13px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span
              className="block truncate text-[9.5px] leading-[1.35] font-semibold text-foreground"
              title={attachment.fileName}
            >
              {attachment.fileName}
            </span>
            <span
              className="block truncate text-[8.5px] leading-[1.4] text-muted-foreground"
              title={[sizeLabel, uploadedLabel].filter(Boolean).join(" · ")}
            >
              {[sizeLabel, uploadedLabel].filter(Boolean).join(" · ")}
            </span>
          </span>
        </button>
        {canEdit ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onRemove(slot, attachment);
            }}
            disabled={disabled || removing}
            aria-label={`移除${slot.ariaLabel}`}
            className="shrink-0 rounded-[4px] p-[2px] text-[14px] leading-none text-muted-foreground hover:bg-primary-soft hover:text-primary-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-40"
          >
            {removing ? "…" : <X aria-hidden="true" className="size-3.5" />}
          </button>
        ) : null}
      </div>
    );
  }

  if (!canEdit) {
    // 只读（done/cancelled 或阶段不允许）：不渲染上传按钮（026 §4.5）。
    return (
      <div className="flex min-h-[52px] min-w-0 items-center gap-2 rounded-[8px] border border-dashed border-input bg-surface-raised px-[9px] py-[7px]">
        <span className="flex size-[26px] shrink-0 items-center justify-center rounded-[6px] border border-border bg-card text-muted-foreground">
          <TileIcon aria-hidden="true" className="size-[13px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[9.5px] leading-[1.35] font-semibold text-foreground">
            {slot.label}
          </span>
          <span className="block truncate text-[8.5px] leading-[1.4] text-muted-foreground">未上传</span>
        </span>
      </div>
    );
  }

  return (
    <>
      <input
        ref={fileRef}
        id={inputId}
        type="file"
        accept={ATTACHMENT_ACCEPT}
        className="hidden"
        onChange={(event) => {
          onUpload(slot, event.target.files?.[0], event.currentTarget);
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        aria-label={`上传${slot.ariaLabel}`}
        className="flex min-h-[52px] min-w-0 items-center gap-2 rounded-[8px] border border-dashed border-input bg-surface-raised px-[9px] py-[7px] text-left hover:border-primary-border hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-55"
      >
        <span className="flex size-[26px] shrink-0 items-center justify-center rounded-[6px] border border-border bg-card text-muted-foreground">
          <TileIcon aria-hidden="true" className="size-[13px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[9.5px] leading-[1.35] font-semibold text-foreground">
            {slot.label}
          </span>
          <span className="block truncate text-[8.5px] leading-[1.4] text-muted-foreground">
            {busy ? "上传中…" : "点击上传"}
          </span>
        </span>
      </button>
    </>
  );
}
