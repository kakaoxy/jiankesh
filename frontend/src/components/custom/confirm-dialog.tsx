"use client";

import { OverlayPanel } from "@/components/custom/overlay-panel";
import { ActionButton } from "@/components/custom/action-button";

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText = "确认",
  cancelText = "取消",
  onConfirm,
  destructive = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  destructive?: boolean;
}) {
  return (
    <OverlayPanel
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      variant="modal"
      footer={
        <>
          <ActionButton variant="secondary" onClick={() => onOpenChange(false)}>
            {cancelText}
          </ActionButton>
          <ActionButton
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
            className={destructive ? "bg-destructive hover:bg-destructive/90 active:bg-destructive/80" : undefined}
          >
            {confirmText}
          </ActionButton>
        </>
      }
    >
      <p className="m-0 text-[12.5px] leading-[1.6] text-muted-foreground">{description}</p>
    </OverlayPanel>
  );
}
