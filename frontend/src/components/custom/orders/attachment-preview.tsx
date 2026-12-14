"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Image as ImageIcon, Loader2 } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import {
  ATTACHMENT_STAGE_LABELS,
  attachmentCategoryLabel,
  attachmentPreviewUrl,
  formatAttachmentSize,
  isImageAttachment,
  isPdfAttachment,
} from "@/lib/orders/attachments";
import type { OrderAttachment } from "@/lib/orders/types";

type PreviewState = "loading" | "ready" | "error";

/** 触屏点按也会触发 focus；只有键盘焦点才弹悬浮卡，`:focus-visible` 不可用时退回显示。 */
function isKeyboardFocus(element: HTMLElement): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
}

function useAttachmentBlob(url: string | undefined) {
  const [state, setState] = useState<{ status: PreviewState; url?: string }>({ status: "loading" });

  useEffect(() => {
    if (!url) return;
    let active = true;
    let objectUrl: string | null = null;
    fetch(url, { credentials: "same-origin" })
      .then((response) => {
        if (!response.ok) throw new Error("附件读取失败");
        return response.blob();
      })
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ status: "ready", url: objectUrl });
      })
      .catch(() => {
        if (active) setState({ status: "error" });
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  return state;
}

function PreviewBody({ item }: { item: OrderAttachment }) {
  const blob = useAttachmentBlob(attachmentPreviewUrl(item.downloadUrl));
  if (blob.status === "loading") {
    return (
      <div className="flex h-48 items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        正在加载预览…
      </div>
    );
  }
  if (blob.status === "error" || !blob.url) {
    return (
      <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-border text-xs text-muted-foreground">
        <p>预览加载失败，请下载后查看。</p>
        <a href={item.downloadUrl} download={item.fileName} className="font-semibold text-primary-text hover:underline">
          下载文件
        </a>
      </div>
    );
  }
  if (isImageAttachment(item.contentType)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- 预览的是接口返回的临时 blob，不走图片优化器
      <img
        src={blob.url}
        alt={item.fileName}
        className="mx-auto max-h-[70vh] w-auto max-w-full rounded-[6px] object-contain"
      />
    );
  }
  if (isPdfAttachment(item.contentType)) {
    return (
      <iframe
        src={blob.url}
        title={`${item.fileName} 预览`}
        className="h-[70vh] w-full rounded-[6px] border border-border bg-white"
      />
    );
  }
  return (
    <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-border text-xs text-muted-foreground">
      <FileText aria-hidden="true" className="size-6" />
      <p>该文件格式暂不支持在线预览，请下载查看。</p>
    </div>
  );
}

export function AttachmentPreviewDialog({
  item,
  open,
  onOpenChange,
}: {
  item: OrderAttachment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <OverlayPanel
      open={open}
      onOpenChange={onOpenChange}
      title={item?.fileName ?? "附件预览"}
      description={
        item
          ? `${ATTACHMENT_STAGE_LABELS[item.stage]} · ${attachmentCategoryLabel(item.category)} · ${formatAttachmentSize(item.sizeBytes)}`
          : undefined
      }
      widthClassName="w-[min(960px,calc(100vw-32px))]"
      footer={
        <div className="flex justify-end gap-2">
          {item ? (
            <a
              href={item.downloadUrl}
              download={item.fileName}
              className="inline-flex h-9 items-center justify-center rounded-[6px] bg-primary px-[14px] text-xs font-semibold text-primary-foreground hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              下载文件
            </a>
          ) : null}
          <ActionButton variant="secondary" onClick={() => onOpenChange(false)}>
            关闭
          </ActionButton>
        </div>
      }
    >
      {item ? <PreviewBody key={item.id} item={item} /> : null}
    </OverlayPanel>
  );
}

function HoverContent({ item }: { item: OrderAttachment }) {
  const blob = useAttachmentBlob(attachmentPreviewUrl(item.downloadUrl));
  if (blob.status === "loading") {
    return (
      <div className="flex h-36 items-center justify-center gap-2 text-[12px] text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
        正在加载…
      </div>
    );
  }
  if (blob.status === "error" || !blob.url) {
    return <p className="flex h-36 items-center justify-center text-[12px] text-muted-foreground">预览不可用，请下载查看。</p>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 悬浮预览使用接口 blob
    <img src={blob.url} alt={item.fileName} className="max-h-[220px] w-full rounded-[6px] object-contain" />
  );
}

function AttachmentName({
  item,
  onPreview,
  showCategory = false,
}: {
  item: OrderAttachment;
  onPreview: (item: OrderAttachment) => void;
  showCategory?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const anchorRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const image = isImageAttachment(item.contentType);

  const clearHide = useCallback(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);

  const show = useCallback(() => {
    if (!image || !anchorRef.current) return;
    clearHide();
    const rect = anchorRef.current.getBoundingClientRect();
    const width = 300;
    const height = 286;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    const top =
      rect.bottom + 8 + height > window.innerHeight
        ? Math.max(8, rect.top - height - 8)
        : rect.bottom + 8;
    setPosition({ left, top });
    setOpen(true);
  }, [clearHide, image]);

  const hide = useCallback(() => {
    if (!image) return;
    clearHide();
    hideTimer.current = setTimeout(() => setOpen(false), 200);
  }, [clearHide, image]);

  useEffect(() => () => clearHide(), [clearHide]);

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={(event) => {
          if (isKeyboardFocus(event.currentTarget)) show();
        }}
        onBlur={(event) => {
          if (!cardRef.current?.contains(event.relatedTarget as Node | null)) hide();
        }}
        onClick={() => onPreview(item)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex min-w-0 flex-1 items-start gap-1.5 text-left text-[12px] text-foreground hover:text-primary-text focus-visible:outline-2 focus-visible:outline-primary-focus"
      >
        {image ? (
          <ImageIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <FileText aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate" title={item.fileName}>{item.fileName}</span>
          {showCategory ? (
            <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
              {attachmentCategoryLabel(item.category)} · {formatAttachmentSize(item.sizeBytes)}
            </span>
          ) : null}
        </span>
      </button>
      {open
        ? createPortal(
            <div
              ref={cardRef}
              role="dialog"
              aria-label={`${item.fileName} 快速预览`}
              style={{ left: position.left, top: position.top }}
              onMouseEnter={clearHide}
              onMouseLeave={hide}
              className="fixed z-[90] w-[300px] rounded-[12px] border border-border bg-card p-2 shadow-dialog"
            >
              <HoverContent item={item} />
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-divider-users pt-2">
                <p className="min-w-0 truncate text-[12px] text-muted-foreground">
                  {attachmentCategoryLabel(item.category)} · {formatAttachmentSize(item.sizeBytes)}
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onPreview(item);
                    }}
                    className="text-[12px] font-semibold text-primary-text hover:underline"
                  >
                    查看大图
                  </button>
                  <a
                    href={item.downloadUrl}
                    download={item.fileName}
                    className="text-[12px] font-semibold text-primary-text hover:underline"
                  >
                    下载
                  </a>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function AttachmentFileRow({
  item,
  onPreview,
  showCategory = false,
}: {
  item: OrderAttachment;
  onPreview: (item: OrderAttachment) => void;
  showCategory?: boolean;
}) {
  return (
    <li className="flex items-center justify-between gap-2 rounded-[6px] px-1 py-1 hover:bg-surface-hover">
      <AttachmentName item={item} onPreview={onPreview} showCategory={showCategory} />
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onPreview(item)}
          className="rounded-[6px] px-1.5 py-1 text-[12px] font-medium text-primary-text hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          预览
        </button>
        <a
          href={item.downloadUrl}
          download={item.fileName}
          className="rounded-[6px] px-1.5 py-1 text-[12px] font-medium text-primary-text hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          下载
        </a>
      </div>
    </li>
  );
}
