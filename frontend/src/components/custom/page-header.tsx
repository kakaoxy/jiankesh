import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head flex items-start justify-between gap-6">
      <div>
        <p className="mb-2 text-[9.5px] font-bold tracking-[0.18em] text-primary-text uppercase">
          {eyebrow}
        </p>
        <h1 className="m-0 text-2xl leading-[1.3] font-bold tracking-[-0.02em] text-foreground">
          {title}
        </h1>
        {description ? (
          <p className="mt-[7px] text-[12.5px] leading-[1.6] text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="page-head-actions flex shrink-0 items-center gap-2 pt-1">{actions}</div> : null}
    </div>
  );
}
