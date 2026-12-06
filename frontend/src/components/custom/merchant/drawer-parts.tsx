import type { ReactNode } from "react";

import { ActionButton } from "@/components/custom/action-button";
import { FormError, SectionTitle, StatusToggle } from "@/components/custom/banks/drawer-parts";

export const MERCHANT_STATUS_OPTIONS = [
  { value: "active", label: "启用" },
  { value: "disabled", label: "停用" },
] as const;

export function MerchantServerError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-[6px] border border-primary-border bg-primary-soft px-3 py-2 text-[11px] text-primary-text"
    >
      {message}
    </p>
  );
}

export function MerchantFormFooter({
  formId,
  mode,
  submitting,
  createLabel,
  cancelVariant = "secondary",
  onCancel,
}: {
  formId: string;
  mode: "create" | "edit";
  submitting: boolean;
  createLabel: string;
  cancelVariant?: "secondary" | "ghost";
  onCancel: () => void;
}) {
  return (
    <div className="flex w-full items-center justify-between gap-3">
      <p className="text-[9.5px] text-text-faint">
        带 <span className="text-primary-text">*</span> 为必填项
      </p>
      <div className="flex items-center gap-2">
        <ActionButton variant={cancelVariant} onClick={onCancel} disabled={submitting}>
          取消
        </ActionButton>
        <ActionButton type="submit" form={formId} disabled={submitting}>
          {submitting ? "保存中…" : mode === "edit" ? "保存修改" : createLabel}
        </ActionButton>
      </div>
    </div>
  );
}

/** 状态段：门店/经纪人共用，仅章节序号与文案不同。 */
export function MerchantStatusSection<T extends string>({
  index,
  title,
  hint,
  label,
  description,
  value,
  options,
  onChange,
  error,
  children,
}: {
  index: string;
  title: string;
  hint: string;
  label: string;
  description: ReactNode;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  error?: string;
  children?: ReactNode;
}) {
  return (
    <section>
      <SectionTitle index={index} title={title} hint={hint} />
      <div className="grid grid-cols-2 items-start gap-3">
        <div className="flex flex-col gap-[6px]">
          <span className="text-xs font-semibold text-foreground">{label}</span>
          <StatusToggle value={value} onChange={onChange} options={options} />
          <FormError>{error}</FormError>
        </div>
        <p className="pt-6 text-[10px] leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** 编辑态删除段：门店/经纪人共用危险区样式。 */
export function MerchantDeleteSection({
  title,
  description,
  actionLabel,
  onDelete,
}: {
  title: string;
  description: ReactNode;
  actionLabel: string;
  onDelete: () => void;
}) {
  return (
    <section className="rounded-[8px] border border-primary-border bg-primary-soft/40 p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-primary-text">{title}</p>
          <p className="mt-1 max-w-[380px] text-[9.5px] leading-relaxed text-muted-foreground">
            {description}
          </p>
        </div>
        <ActionButton type="button" variant="dangerText" onClick={onDelete}>
          {actionLabel}
        </ActionButton>
      </div>
    </section>
  );
}
