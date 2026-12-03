import { cn } from "@/lib/utils";

const palette = [
  "bg-primary-warm text-foreground",
  "bg-avatar-blue text-status-development-foreground",
  "bg-status-integrated text-status-integrated-foreground",
  "bg-status-production text-status-production-foreground",
];

export function UserAvatar({
  name,
  size = 32,
  className,
  tone = "warm",
}: {
  name: string;
  size?: 24 | 30 | 32;
  className?: string;
  tone?: "warm" | "blue" | "auto";
}) {
  const initial = name.trim().slice(0, 1) || "?";
  const paletteClass =
    tone === "blue"
      ? palette[1]
      : tone === "auto"
        ? palette[(name.codePointAt(0) ?? 0) % palette.length]
        : palette[0];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold",
        paletteClass,
        size === 32 && "size-8 text-xs",
        size === 30 && "size-[30px] text-[11px]",
        size === 24 && "size-6 text-[10px]",
        className,
      )}
    >
      {initial}
    </span>
  );
}
