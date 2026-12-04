import { FileText, Landmark } from "lucide-react";

/** 抽屉内的视觉小件：章节标题、状态切换、销售端预览。 */
export function DrawerEyebrow({ text }: { text: string }) {
  return (
    <p className="mb-1 text-[9px] font-semibold tracking-[0.16em] text-primary-text uppercase">
      {text}
    </p>
  );
}

export function SectionTitle({
  index,
  title,
  hint,
}: {
  index: string;
  title: string;
  hint?: string;
}) {
  return (
    <div className="mb-3 flex items-center gap-2 border-b border-divider-users pb-2">
      <span className="flex size-[18px] items-center justify-center rounded-full bg-primary-soft text-[9px] font-bold text-primary-text">
        {index}
      </span>
      <h3 className="text-[12px] font-bold">{title}</h3>
      {hint ? <span className="ml-auto text-[9.5px] text-text-faint">{hint}</span> : null}
    </div>
  );
}

export function StatusToggle<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string }[];
}) {
  return (
    <div
      role="group"
      aria-label="状态"
      className="flex h-[38px] items-center gap-1 rounded-[6px] border border-input bg-card p-1"
    >
      {options.map((item) => {
        const active = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(item.value)}
            className={[
              "h-full flex-1 rounded-[4px] text-[11.5px] font-semibold transition-colors",
              active
                ? "bg-primary-soft-strong text-primary-text"
                : "text-muted-foreground hover:bg-surface-raised",
            ].join(" ")}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function SalesPreview({
  name,
  caption,
  isBranch,
}: {
  name: string;
  caption: string;
  isBranch: boolean;
}) {
  const Icon = isBranch ? Landmark : FileText;
  return (
    <div className="rounded-[8px] border border-divider-users bg-surface-raised px-3 py-2.5">
      <p className="text-[9px] font-semibold tracking-[0.08em] text-text-faint">销售端可见</p>
      <div className="mt-1.5 flex h-9 items-center gap-2 rounded-[6px] border border-input bg-card px-2.5 text-[11.5px]">
        <span className="flex size-5 items-center justify-center rounded-[4px] bg-primary-soft-strong text-[9px] font-bold text-primary-text">
          {name ? name.slice(0, 1) : "—"}
        </span>
        <span className={name ? "truncate font-medium" : "truncate text-text-faint"}>
          {name || (isBranch ? "机构（支行 / 营业部）" : "合作银行")}
        </span>
        <Icon aria-hidden="true" className="ml-auto size-3.5 text-text-faint" />
      </div>
      <p className="mt-1.5 text-[9.5px] leading-relaxed text-muted-foreground">{caption}</p>
    </div>
  );
}

export function FormError({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-[11px] text-destructive">
      {children}
    </p>
  );
}
