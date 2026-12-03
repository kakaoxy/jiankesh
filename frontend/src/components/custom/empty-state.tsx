import type { ReactNode } from "react";
import { AlertCircle, Inbox } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { cn } from "@/lib/utils";

export function EmptyState({
  title = "暂无数据",
  description,
  action,
  className,
  variant = "table",
  icon,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  variant?: "table" | "page";
  icon?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-6 text-center",
        variant === "table" ? "min-h-[240px]" : "min-h-[360px]",
        className,
      )}
    >
      <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary-text">
        {icon ?? <Inbox aria-hidden="true" className="size-6" strokeWidth={1.5} />}
      </span>
      <p className="m-0 text-[13px] font-bold text-foreground">{title}</p>
      {description ? <p className="mt-[6px] mb-0 text-[11.5px] text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "加载失败",
  description = "服务暂时不可用，请稍后重试。",
  onRetry,
  className,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[360px] flex-col items-center justify-center px-6 text-center",
        className,
      )}
    >
      <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary-text">
        <AlertCircle aria-hidden="true" className="size-6" strokeWidth={1.5} />
      </span>
      <p className="m-0 text-[13px] font-bold text-foreground">{title}</p>
      <p className="mt-[6px] mb-0 text-[11.5px] text-muted-foreground">{description}</p>
      {onRetry ? (
        <ActionButton variant="secondary" className="mt-4" onClick={onRetry}>
          重试
        </ActionButton>
      ) : null}
    </div>
  );
}
