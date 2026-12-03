import type { ReactNode } from "react";

import { BrandMark } from "@/components/custom/brand-mark";

export default function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <div className="login-split">
      <section className="login-visual">
        <div className="flex items-center gap-3">
          <BrandMark size={40} />
          <span className="flex flex-col gap-[2px]">
            <span className="text-[15px] font-bold tracking-[-0.01em]">间客权证</span>
            <span className="text-[9px] font-semibold tracking-[0.16em] text-muted-foreground">
              EVREGHEN COMMAND · OPS
            </span>
          </span>
        </div>

        <div className="flex max-w-[560px] flex-1 flex-col justify-center py-8">
          <p className="mb-[14px] text-[10px] font-bold tracking-[0.18em] text-primary-text">
            SECURE WORKSPACE / 内部作业平台
          </p>
          <h1 className="m-0 text-[42px] leading-[1.2] font-bold tracking-[-0.025em]">
            从一张报单开始，
            <br />
            让每笔按揭都有迹可循。
          </h1>
          <p className="mt-[18px] mb-0 max-w-[470px] text-[13px] leading-[1.8] text-muted-foreground">
            销售报单、跟单配单、支行签约、审批放款、财务回款与绩效结算，在同一条业务链路上协同。
          </p>
        </div>

        <div className="flex items-center justify-between border-t border-border pt-[18px]">
          <p className="m-0 text-[10.5px] tracking-[0.04em] text-muted-foreground">
            销售报单 · 运营跟单 · 财务结算 · 系统管理
          </p>
          <p className="m-0 text-[10.5px] text-text-faint">© 2026</p>
        </div>
      </section>

      <section className="login-panel">
        <span aria-hidden="true" className="login-ring login-ring-one" />
        <span aria-hidden="true" className="login-ring login-ring-two" />
        <span aria-hidden="true" className="login-ring login-ring-three" />
        <div className="absolute top-8 left-10 flex items-center gap-2">
          <span className="size-[6px] rounded-full bg-white opacity-80" />
          <span className="text-[10px] font-semibold tracking-[0.16em] text-white/82">
            INTERNAL SYSTEM · 仅限授权人员
          </span>
        </div>
        <div className="relative z-10 w-full max-w-[420px]">{children}</div>
      </section>
    </div>
  );
}
