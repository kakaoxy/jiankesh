"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

export function MobileField({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-[12px] leading-[18px] text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "m-0 min-w-0 text-right text-[13px] leading-[20px] break-words text-foreground",
          mono && "font-mono tabular-nums whitespace-nowrap",
        )}
      >
        {children}
      </dd>
    </div>
  );
}
