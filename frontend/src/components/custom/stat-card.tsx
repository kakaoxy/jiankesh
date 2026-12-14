import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  unit = "人",
  hint,
  className,
}: {
  label: string;
  value: number | string;
  unit?: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-[12px] border border-border bg-card px-[18px] py-[14px] shadow-subtle",
        className,
      )}
    >
      <p className="m-0 text-[12px] font-semibold tracking-[0.06em] text-muted-foreground">
        {label}
      </p>
      <p className="mt-[6px] mb-0 flex items-baseline gap-[5px]">
        <span className="text-2xl font-bold tracking-[-0.02em] text-foreground">
          {typeof value === "number" ? value.toLocaleString("zh-CN") : value}
        </span>
        {hint ? <span className="text-[12px] text-text-faint">{hint}</span> : null}
        {!hint && unit ? <span className="text-[12px] text-text-faint">{unit}</span> : null}
      </p>
    </div>
  );
}
