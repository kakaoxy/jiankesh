import type { Metadata } from "next";

import { BrandMark } from "@/components/custom/brand-mark";
import { firstParam, type RouteSearchParams } from "@/lib/route-params";

export const metadata: Metadata = { title: "绑定微信提醒" };

// 只读查询串渲染结果，不参与预渲染。
export const instant = false;

type BindOutcome = "ok" | "conflict" | "expired" | "error" | "disabled";

const OUTCOME_TEXT: Record<BindOutcome, { title: string; detail: string }> = {
  ok: {
    title: "微信绑定成功",
    detail: "接下来请在微信里关注「间客权证」服务号，报单提醒才会真正发出去。",
  },
  conflict: {
    title: "这个微信已绑定其他员工",
    detail: "请回到小程序「我的」→「微信提醒」重新获取绑定链接，或联系管理员解绑后再试。",
  },
  expired: {
    title: "绑定链接已失效",
    detail: "绑定链接 5 分钟内有效。请回到小程序「我的」→「微信提醒」重新点击「开启报单提醒」。",
  },
  error: {
    title: "微信授权未完成",
    detail: "可能是网络或微信侧临时异常，请回到小程序重新发起绑定；多次失败请联系管理员。",
  },
  disabled: {
    title: "微信提醒暂未开放",
    detail: "服务号通知能力还在配置中，开通后小程序会提示你重新绑定。",
  },
};

function isOutcome(value: string): value is BindOutcome {
  return (
    value === "ok" ||
    value === "conflict" ||
    value === "expired" ||
    value === "error" ||
    value === "disabled"
  );
}

export default async function WechatBindPage({
  searchParams,
}: {
  searchParams: Promise<RouteSearchParams>;
}) {
  const params = await searchParams;
  const ticket = firstParam(params, "ticket");
  const rawResult = firstParam(params, "result");
  const reason = firstParam(params, "reason");
  const outcome = isOutcome(rawResult) ? rawResult : null;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-4 py-10">
      <section className="w-[min(440px,100%)] rounded-[12px] border border-border bg-card p-7 shadow-dialog">
        <header className="flex items-center gap-3">
          <BrandMark size={36} />
          <div>
            <h1 className="text-[17px] leading-tight font-bold tracking-[-0.01em] text-foreground">
              微信报单提醒
            </h1>
            <p className="mt-0.5 text-[12px] text-muted-foreground">间客权证 · 服务号通知绑定</p>
          </div>
        </header>

        {outcome ? (
          <div className="mt-6">
            <p className="text-[15px] font-semibold text-foreground">{OUTCOME_TEXT[outcome].title}</p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              {OUTCOME_TEXT[outcome].detail}
            </p>
            {reason && outcome !== "ok" ? (
              <p className="mt-2 rounded-[8px] bg-surface-raised px-3 py-2 text-[12px] text-muted-foreground">
                {reason}
              </p>
            ) : null}
            {outcome === "ok" ? <FollowGuide /> : null}
          </div>
        ) : ticket ? (
          <div className="mt-6">
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              报单后，具备跟单权限的同事会收到微信提醒。绑定后无需每次授权，只需保持关注服务号。
            </p>
            {/* 整页跳转到后端授权入口，由后端 302 到微信网页授权，不需要前端登录态 */}
            <a
              href={`/api/v1/wechat/oa/authorize?ticket=${encodeURIComponent(ticket)}`}
              className="mt-5 inline-flex h-10 w-full items-center justify-center rounded-[6px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              微信授权绑定
            </a>
            <p className="mt-3 text-[12px] text-muted-foreground">
              微信只提供 openid 用于发送提醒，不会读取昵称、头像与手机号。
            </p>
          </div>
        ) : (
          <div className="mt-6">
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              请先在小程序里打开本页：进入「我的」→「微信提醒」→「开启报单提醒」。
              直接分享的链接超过 5 分钟会失效。
            </p>
          </div>
        )}
      </section>
    </main>
  );
}

function FollowGuide() {
  return (
    <div className="mt-5 rounded-[8px] border border-border bg-surface-raised p-4">
      <p className="text-[13px] font-semibold text-foreground">关注服务号（必做）</p>
      <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
        微信规定模板消息只能发给已关注服务号的用户。请在微信中搜索并关注服务号「间客权证」，
        然后回到小程序「我的」→「微信提醒」点击「我已关注，刷新」。
      </p>
      {/* T#WX-OA-8：真实服务号二维码由运营提供，替换为 /fuwuhao-qrcode.png 前先保留占位说明 */}
      <div className="mt-3 flex h-[132px] items-center justify-center rounded-[6px] border border-dashed border-border-hover text-[12px] text-muted-foreground">
        公众号二维码待替换（T#WX-OA-8）
      </div>
    </div>
  );
}
