import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const actionButtonVariants = cva(
  "inline-flex items-center justify-center gap-[7px] whitespace-nowrap rounded-[6px] text-[14px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-primary-strong active:bg-primary-deep",
        secondary:
          "border border-input bg-card text-foreground hover:border-border-hover hover:bg-surface-raised active:bg-surface-hover",
        ghost: "bg-transparent text-white/70 hover:bg-white/10 hover:text-white",
        dangerText:
          "bg-transparent text-primary-text hover:text-primary active:text-primary-deep dark:hover:text-primary-focus dark:active:text-primary-warm",
      },
      size: {
        lg: "h-10 px-4",
        md: "h-9 px-[14px]",
        sm: "h-8 px-3 text-[13px]",
        xs: "h-7 px-2 text-[12px]",
        icon: "size-9",
        iconSm: "size-8",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "lg",
    },
  },
);

export interface ActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof actionButtonVariants> {}

export const ActionButton = React.forwardRef<HTMLButtonElement, ActionButtonProps>(
  ({ className, variant, size, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(actionButtonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);
ActionButton.displayName = "ActionButton";
