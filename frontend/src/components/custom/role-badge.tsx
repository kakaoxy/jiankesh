import { cn } from "@/lib/utils";

const roleStyles: Record<string, { label: string; className: string }> = {
  admin: { label: "管理员", className: "bg-primary-soft-strong text-primary-text" },
  operations: { label: "跟单人", className: "bg-status-development text-status-development-foreground" },
  finance: { label: "财务", className: "bg-status-integrated text-status-integrated-foreground" },
  sales: { label: "销售/报单人", className: "bg-status-planned text-status-planned-foreground" },
  contract_signer: {
    label: "签约员",
    className: "bg-status-production text-status-production-foreground",
  },
};

export type RoleCode = keyof typeof roleStyles;

export function RoleBadge({ roleCode, className }: { roleCode: string; className?: string }) {
  const style = roleStyles[roleCode] ?? roleStyles.sales;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-[3px] text-[12px] font-semibold whitespace-nowrap",
        style.className,
        className,
      )}
    >
      {style.label}
    </span>
  );
}

export function RoleBadgeGroup({ roles }: { roles: string[] }) {
  const visible = roles.slice(0, 3);
  const rest = roles.length - visible.length;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {visible.map((role) => (
        <RoleBadge key={role} roleCode={role} />
      ))}
      {rest > 0 ? (
        <span className="inline-flex items-center rounded-full bg-status-planned px-[7px] py-[3px] text-[12px] font-semibold text-status-planned-foreground">
          +{rest}
        </span>
      ) : null}
    </span>
  );
}
