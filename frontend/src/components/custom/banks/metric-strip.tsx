import * as React from "react";

export type MetricItem = {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
};

/** 四格 KPI：合作银行与信贷员名册共用，视觉对齐设计稿的单卡分栏。 */
export function MetricStrip({ items }: { items: MetricItem[] }) {
  return (
    <dl className="grid grid-cols-2 overflow-hidden rounded-[10px] border border-border bg-card sm:grid-cols-4">
      {items.map((item, index) => (
        <div
          key={item.label}
          className={[
            "border-divider-users px-4 py-[11px]",
            index % 2 === 0 ? "border-r" : "",
            index < items.length - 2 ? "border-b" : "",
            "sm:border-b-0",
            index < items.length - 1 ? "sm:border-r" : "sm:border-r-0",
          ].join(" ")}
        >
          <dt className="text-[9.5px] font-medium text-muted-foreground">{item.label}</dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="text-xl leading-none font-bold tracking-[-0.02em] tabular-nums">
              {item.value}
            </span>
            {item.hint ? (
              <span className="text-[10.5px] text-muted-foreground">{item.hint}</span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
