"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";

export function ContractToolConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  cancelText,
  confirmText,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  cancelText: string;
  confirmText: string;
  onConfirm: () => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="ct-modal-mask" />
        <DialogPrimitive.Content className="ct-modal fixed top-1/2 left-1/2 z-[70] -translate-x-1/2 -translate-y-1/2 focus:outline-none" aria-modal="true">
          <DialogPrimitive.Title asChild>
            <h3>{title}</h3>
          </DialogPrimitive.Title>
          <DialogPrimitive.Description asChild>
            <p>{description}</p>
          </DialogPrimitive.Description>
          <div className="ct-modal-actions">
            <button type="button" className="ct-btn ct-btn-outline" onClick={() => onOpenChange(false)}>
              {cancelText}
            </button>
            <button type="button" className="ct-btn ct-btn-primary" onClick={onConfirm}>
              {confirmText}
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
