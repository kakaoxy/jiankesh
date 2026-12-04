import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { BrandMark } from "@/components/custom/brand-mark";

const PROCESS_STEPS = [
  { title: "报单预约", description: "销售提交客户、房产、意向银行与预约签单时间" },
  { title: "派单配单", description: "跟单人认领预约单，确定签单支行与信贷员" },
  { title: "签约立单", description: "签署贷款合同，生成按揭订单编号与财务订单" },
  { title: "审批通过", description: "登记实际审批金额，业务端确认或驳回" },
  { title: "银行放款", description: "再次确认放款金额，应收确立、返佣触发" },
  { title: "回款结算", description: "回款匹配、财务结算与绩效佣金锁定" },
];

// 登录布局读取 Cookie/Header 做服务端重定向，属于阻塞式路由，不参与预渲染。
export const instant = false;

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const store = await cookies();
  const currentPath = (await headers()).get("x-current-path") ?? "";
  // 只有 expired/pending 两个精确值才允许已登录用户停留在登录页；
  // 避免 `currentPath.includes("reason=")` 被任意查询串绕过。
  const queryStart = currentPath.indexOf("?");
  const reason = new URLSearchParams(queryStart >= 0 ? currentPath.slice(queryStart + 1) : "").get("reason");
  const isExpiredEntry = reason === "expired" || reason === "pending";

  if (store.has("jk_session") && !isExpiredEntry) {
    redirect("/");
  }

  return (
    <div className="login-split">
      <section className="login-visual">
        <div className="flex items-center gap-3">
          <BrandMark size={40} className="rounded-[10px]" />
          <span className="flex flex-col gap-[2px]">
            <span className="text-[15px] font-bold tracking-[-0.01em]">间客权证</span>
            <span className="text-[9px] font-semibold tracking-[0.16em] text-muted-foreground">
              EVREGHEN COMMAND · OPS
            </span>
          </span>
        </div>

        <div className="flex max-w-[560px] flex-1 flex-col justify-center py-8 pb-3">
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

          <ol className="mt-[34px] mb-0 flex list-none flex-col p-0">
            {PROCESS_STEPS.map((step, index) => {
              const isLast = index === PROCESS_STEPS.length - 1;
              return (
                <li key={step.title} className="flex items-stretch gap-[14px]">
                  <span className="flex w-[26px] shrink-0 flex-col items-center">
                    <span
                      className={
                        isLast
                          ? "flex size-[26px] items-center justify-center rounded-full border border-primary bg-primary text-[9.5px] font-bold text-white"
                          : "flex size-[26px] items-center justify-center rounded-full border border-border bg-white text-[9.5px] font-bold text-primary-text"
                      }
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {!isLast ? <span className="my-[6px] w-px flex-1 bg-border" /> : null}
                  </span>
                  <div className={isLast ? "" : "pb-[18px]"}>
                    <p className="m-0 text-[13px] font-semibold">{step.title}</p>
                    <p className="mt-[3px] mb-0 text-[11.5px] leading-[1.5] text-muted-foreground">
                      {step.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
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
        <div className="relative z-10 w-full max-w-[400px]">{children}</div>
        <p className="absolute bottom-6 m-0 text-[10.5px] tracking-[0.04em] text-white/66">
          间客权证 v0.2.0 · Evreghen Command
        </p>
      </section>
    </div>
  );
}
