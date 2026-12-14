"use client";


import { cn } from "@/lib/utils";
import type { BusinessConfirmStatus, Order, TimelineItem } from "@/lib/orders/types";

export function SalesSteps({ order, status }: { order: Order; status: BusinessConfirmStatus }) {
  const steps = [
    { label: "提交报单", done: true },
    { label: "分配签单银行", done: true },
    { label: "签单确认", done: Boolean(order.orderNo) },
    { label: "审批与业务确认", done: status === "confirmed", active: status !== "confirmed" },
    { label: "放款与完结", done: order.stage === "disbursed" || order.stage === "done", active: false },
  ];
  return (
    <div className="flex items-center gap-0 overflow-x-auto rounded-[8px] border border-border bg-card px-3.5 py-2">
      {steps.map((step, index) => (
        <div key={step.label} className="flex min-w-0 flex-1 items-center gap-2">
          <div className="flex min-w-[100px] items-start gap-1.5">
            <span
              className={cn(
                "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold",
                step.done ? "bg-primary-soft text-primary-text" : step.active ? "bg-primary text-white" : "bg-secondary text-muted-foreground",
              )}
            >
              {step.done ? "✓" : index + 1}
            </span>
            <span className={cn("text-[12px] leading-tight", step.active ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {step.label}
              <span className="mt-0.5 block text-[12px] font-normal text-muted-foreground">
                {step.done ? "已完成" : step.active ? "进行中" : "待处理"}
              </span>
            </span>
          </div>
          {index < steps.length - 1 ? <span className="h-px min-w-3 flex-1 bg-border" /> : null}
        </div>
      ))}
    </div>
  );
}

export function ReviewItem({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-[8px] border border-border bg-surface-raised px-3 py-2.5">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-foreground">{value}</p>
      <p className="mt-0.5 text-[12px] text-muted-foreground">{hint}</p>
    </div>
  );
}

export function SalesInfoGrid({
  items,
  columns = 3,
}: {
  items: {
    label: string;
    value: React.ReactNode;
    full?: boolean;
    mono?: boolean;
    accent?: boolean;
    hint?: string;
    /** 030：次要金额弱化展示。 */
    muted?: boolean;
  }[];
  columns?: 2 | 3;
}) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-4 gap-y-2.5", columns === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
      {items.map((item) => (
        <div key={item.label} className={cn("min-w-0", item.full && "sm:col-span-full")}>
          <dt className="text-[12px] text-muted-foreground">{item.label}</dt>
          <dd
            className={cn(
              "mt-0.5 text-[12px]",
              item.muted ? "font-normal text-muted-foreground" : "font-medium text-foreground",
              item.mono && "font-mono",
              item.accent && "text-primary-text",
            )}
          >
            {item.value}
          </dd>
          {item.hint ? <p className="mt-0.5 text-[12px] text-muted-foreground">{item.hint}</p> : null}
        </div>
      ))}
    </dl>
  );
}

export function SalesInfo({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-[12px] font-medium text-foreground">{value}</p>
    </div>
  );
}

export function Rail({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[8px] border border-border bg-card px-3.5 py-3.5">
      <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

export function StatusLine({ label, value, tone }: { label: string; value: string; tone: string }) {
  const toneClass =
    tone === "green" ? "bg-pill-green text-pill-green-ink" : tone === "amber" ? "bg-pill-amber text-pill-amber-ink" : "bg-secondary text-muted-foreground";
  return (
    <div className="flex items-center justify-between gap-2 text-[12px]">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("inline-flex h-[19px] items-center rounded-full px-1.5 text-[12px] font-medium", toneClass)}>{value}</span>
    </div>
  );
}

export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="space-y-2.5">
      {items.map((item, index) => (
        <li key={`${item.at}-${item.title}`} className="flex gap-2">
          <span className="relative mt-1 flex size-1.5 shrink-0 rounded-full bg-primary">
            {index < items.length - 1 ? <span className="absolute top-2 left-1/2 h-[22px] w-px -translate-x-1/2 bg-border" /> : null}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium text-foreground">{item.title}</p>
            <p className="text-[12px] leading-[1.4] text-muted-foreground">{item.description}</p>
          </div>
          <span className="shrink-0 text-[12px] text-text-faint">{item.at}</span>
        </li>
      ))}
    </ol>
  );
}

export function ModalRow({ label, value, mono = false, strong = false }: { label: string; value: React.ReactNode; mono?: boolean; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-divider-users/70 py-2 text-[12px] last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("text-right font-medium text-foreground", mono && "font-mono", strong && "text-primary-text")}>{value}</span>
    </div>
  );
}
