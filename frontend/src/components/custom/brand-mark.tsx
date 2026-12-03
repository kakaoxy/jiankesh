import Image from "next/image";

import { cn } from "@/lib/utils";

export function BrandMark({ size = 34, className }: { size?: number; className?: string }) {
  return (
    <Image
      src="/brand/logo-quanjianzhengke.png"
      alt="间客权证"
      width={size}
      height={size}
      priority
      className={cn("shrink-0 rounded-[8px] object-cover", className)}
      style={{ width: size, height: size }}
    />
  );
}
