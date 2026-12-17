"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { useToast } from "@/components/custom/toast";
import { cn } from "@/lib/utils";

type OverlayPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  /** 底部区域；传入函数时可拿到带脏数据确认的关闭回调。 */
  footer?: React.ReactNode | ((requestClose: () => void) => React.ReactNode);
  variant?: "modal" | "drawer";
  dirty?: boolean;
  /** 提交中：关闭按钮与 Esc 仍可触发，但提示“正在提交，请稍候”（§4.3）。 */
  submitting?: boolean;
  widthClassName?: string;
  /** 头部左侧图标（36×36 浅红底），弹窗与抽屉均可使用。 */
  icon?: React.ReactNode;
  /** 弹窗右上角关闭按钮；抽屉始终显示。 */
  showClose?: boolean;
  /** 弹窗底部样式：bar 为灰底通栏（带顶边框），默认 plain。 */
  footerVariant?: "plain" | "bar";
  /** 需要盖在已打开的抽屉之上时置顶（删除确认等）。 */
  layer?: "base" | "top";
};

export function OverlayPanel({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  variant = "modal",
  dirty = false,
  submitting = false,
  widthClassName,
  icon,
  showClose = false,
  footerVariant = "plain",
  layer = "base",
}: OverlayPanelProps) {
  const { toast } = useToast();
  // 弹层可嵌套（如维护弹层内再开附件预览），标题/描述 id 必须唯一（L4）。
  const panelId = React.useId();
  const titleId = `${panelId}-title`;
  const descriptionId = `${panelId}-description`;
  const [discardOpen, setDiscardOpen] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  // 程序化打开的抽屉没有 Radix Trigger，关闭后需手动把焦点还给打开它的元素（阶段 5 §3.7）。
  const returnFocusRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement ? active : null;
  }, [open]);

  function requestClose(nextOpen: boolean) {
    if (!nextOpen && submitting) {
      toast({ title: "正在提交，请稍候" });
      return;
    }
    if (!nextOpen && dirty) {
      setDiscardOpen(true);
      return;
    }
    onOpenChange(nextOpen);
  }

  return (
    <>
      <DialogPrimitive.Root open={open} onOpenChange={requestClose}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay
            className={cn(
              "fixed inset-0 bg-[rgba(20,16,12,0.45)] backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=open]:fade-in",
              layer === "top" ? "z-[60]" : "z-40",
            )}
          />
          <DialogPrimitive.Content
            ref={contentRef}
            aria-modal="true"
            aria-labelledby={variant === "drawer" ? "drawer-title" : titleId}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const target = returnFocusRef.current;
              if (target?.isConnected) {
                target.focus();
                return;
              }
              // 批量操作成功后 opener 所在批量栏随选择清空卸载：回退到页签/标题，避免焦点丢到 body。
              const fallback = document.querySelector<HTMLElement>(
                "main [role='tab'][aria-selected='true'], main h1",
              );
              if (fallback) {
                fallback.tabIndex = -1;
                fallback.focus();
              }
            }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              const firstInput = contentRef.current?.querySelector<HTMLElement>(
                "input:not([disabled]), textarea:not([disabled]), select:not([disabled])",
              );
              (firstInput ?? titleRef.current)?.focus();
            }}
            className={cn(
              "fixed bg-card shadow-drawer focus:outline-none",
              layer === "top" ? "z-[70]" : "z-50",
              variant === "modal"
                ? "top-1/2 left-1/2 max-h-[calc(100vh-48px)] w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[12px] p-6 shadow-dialog"
                : "overlay-panel-drawer top-0 right-0 flex h-full max-w-full flex-col",
              widthClassName,
            )}
            aria-describedby={description ? descriptionId : undefined}
          >
            <div
              className={cn(
                variant === "modal"
                  ? icon || showClose
                    ? "flex items-start gap-3"
                    : "flex flex-col gap-2"
                  : "flex items-start justify-between gap-4 border-b border-divider-users px-6 pt-[22px] pb-[18px]",
              )}
            >
              <div
                className={cn(
                  "min-w-0",
                  (icon || (variant === "modal" && showClose) || variant === "drawer") &&
                    "flex flex-1 items-start gap-3",
                )}
              >
                {icon ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-[8px] text-primary-text",
                      variant === "drawer" ? "bg-primary-soft-strong" : "bg-primary-soft",
                    )}
                  >
                    {icon}
                  </span>
                ) : null}
                <div className="min-w-0 flex-1">
                  <DialogPrimitive.Title
                    ref={titleRef}
                    id={variant === "drawer" ? "drawer-title" : titleId}
                    tabIndex={-1}
                    className={cn(
                      "m-0 font-bold text-foreground focus:outline-none",
                      variant === "modal"
                        ? "text-lg leading-[1.4]"
                        : "text-lg leading-[1.4] tracking-[-0.015em]",
                    )}
                  >
                    {title}
                  </DialogPrimitive.Title>
                  {description ? (
                    <DialogPrimitive.Description
                      id={descriptionId}
                      className={cn(
                        "mt-[6px] leading-[1.6] text-muted-foreground",
                        variant === "modal" ? "text-[13px]" : "text-[13px]",
                      )}
                    >
                      {description}
                    </DialogPrimitive.Description>
                  ) : null}
                </div>
              </div>
              {variant === "drawer" || showClose ? (
                <DialogPrimitive.Close asChild>
                  <button
                    type="button"
                    aria-label="关闭"
                    className={cn(
                      "mt-[2px] flex shrink-0 items-center justify-center rounded-[6px] text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus",
                      variant === "drawer" ? "size-8" : "size-7 border border-input bg-card",
                    )}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </DialogPrimitive.Close>
              ) : null}
            </div>
            <div className={cn(variant === "modal" ? "mt-4" : "flex-1 overflow-y-auto px-6 py-5")}>{children}</div>
            {footer ? (
              <div
                className={cn(
                  "flex items-center justify-end gap-2",
                  variant === "modal"
                    ? footerVariant === "bar"
                      ? "-mx-6 -mb-6 mt-6 rounded-b-[14px] border-t border-divider-users bg-background px-6 py-4"
                      : "mt-6"
                    : "border-t border-divider-users px-6 py-[14px]",
                )}
              >
                {typeof footer === "function" ? footer(() => requestClose(false)) : footer}
              </div>
            ) : null}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <DialogPrimitive.Root open={discardOpen} onOpenChange={setDiscardOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-[rgba(20,16,12,0.45)] backdrop-blur-[2px]" />
          <DialogPrimitive.Content className="fixed top-1/2 left-1/2 z-[70] w-[min(400px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[12px] bg-card p-6 shadow-dialog focus:outline-none">
            <DialogPrimitive.Title className="m-0 text-lg font-bold text-foreground">
              放弃未保存的修改？
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="mt-2 text-[13px] leading-[1.6] text-muted-foreground">
              当前修改尚未保存，关闭后将丢失。
            </DialogPrimitive.Description>
            <div className="mt-6 flex justify-end gap-2">
              <ActionButton variant="secondary" onClick={() => setDiscardOpen(false)}>
                继续编辑
              </ActionButton>
              <ActionButton
                onClick={() => {
                  setDiscardOpen(false);
                  onOpenChange(false);
                }}
              >
                放弃修改
              </ActionButton>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
