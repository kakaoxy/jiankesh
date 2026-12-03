import { cn } from "@/lib/utils";

const statusStyles = {
  active: { text: "启用", className: "bg-status-production text-status-production-foreground", dot: "bg-success" },
  disabled: { text: "停用", className: "bg-status-planned text-status-planned-foreground", dot: "bg-text-faint" },
  pending: { text: "待激活", className: "bg-status-mock text-status-mock-foreground", dot: "bg-warning" },
  success: { text: "成功", className: "bg-status-production text-status-production-foreground", dot: undefined },
  failed: { text: "失败", className: "bg-danger-soft text-danger-deep", dot: undefined },
} as const;

export type StatusKind = keyof typeof statusStyles;

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: StatusKind;
  label?: string;
  className?: string;
}) {
  const style = statusStyles[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[5px] rounded-full px-2 py-[3px] text-[10px] font-semibold whitespace-nowrap",
        style.className,
        className,
      )}
    >
      {style.dot ? <span aria-hidden="true" className={cn("size-[5px] rounded-full", style.dot)} /> : null}
      {label ?? style.text}
    </span>
  );
}
