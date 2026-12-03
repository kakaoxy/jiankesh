import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function FilterBar({
  children,
  count,
  className,
}: {
  children: ReactNode;
  count?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 border-b border-divider-users px-[18px] py-[14px]",
        className,
      )}
    >
      {children}
      {count ? <span className="ml-auto text-[11px] text-text-faint">{count}</span> : null}
    </div>
  );
}
