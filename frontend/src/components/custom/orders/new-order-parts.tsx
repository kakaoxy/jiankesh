"use client";

import Link from "next/link";
import { Check, ChevronLeft, Plus, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { bankName, formatWan } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";

export type NewOrderPreviewForm = {
  clientName: string;
  store: string;
  sales: string;
  contractAmount: string;
  amount: string;
  loanMethod: string;
  loanCount: string;
  intentBank: string;
  supervision: string;
};

export function NewOrderSuccess({
  submitted,
  intentBank,
  onReset,
}: {
  submitted: Order;
  intentBank: string;
  onReset: () => void;
}) {
  return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
          <Link href="/sales/orders" className="inline-flex items-center gap-1 hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus">
            <ChevronLeft aria-hidden="true" className="size-3.5" />
            我的订单
          </Link>
          <span>/</span>
          <span>报单</span>
        </div>
        <section className="mx-auto mt-6 w-full max-w-[640px] rounded-[12px] border border-[#b8e6c9] bg-card px-6 py-10 text-center shadow-card">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#e7f8ec] text-[#016630]">
            <Check aria-hidden="true" className="size-7" />
          </span>
          <h1 className="mt-4 text-[22px] font-semibold tracking-[-0.02em] text-foreground">报单已提交</h1>
          <p className="mt-1.5 text-[11px] text-muted-foreground">预约单已生成，跟单人将在 2 小时内联系客户确认签约安排。</p>
          <div className="mx-auto mt-5 flex max-w-[320px] items-center justify-between rounded-[9px] border border-border bg-[#fbf9f7] px-4 py-3 text-left">
            <div>
              <p className="text-[8.5px] text-muted-foreground">预约单号</p>
              <p className="mt-0.5 font-mono text-[18px] font-semibold text-foreground">{submitted.appointmentNo ?? submitted.key}</p>
            </div>
            <span className="inline-flex h-[21px] items-center gap-1 rounded-full bg-[#fdf3df] px-2 text-[9px] font-medium text-[#8a5300]">
              <span className="size-1 rounded-full bg-current" />待派单
            </span>
          </div>
          <div className="mx-auto mt-4 grid max-w-[440px] grid-cols-2 gap-x-6 gap-y-2.5 text-left">
            <Summary label="主贷人" value={submitted.clientName} />
            <Summary label="合同价 / 贷款" value={`${formatWan(submitted.contractAmount)} / ${formatWan(submitted.amount)} 万`} />
            <Summary label="意向银行" value={intentBank === "暂不确定" ? "暂不确定" : bankName(intentBank)} />
            <Summary label="当前状态" value="待派单" />
          </div>
          <p className="mx-auto mt-4 max-w-[440px] text-[9px] leading-[1.6] text-muted-foreground">
            预约单不生成正式订单编号；签单确认后才会生成 JK 编号并锁定政策快照。演示数据未写入后端。
          </p>
          <div className="mt-6 flex justify-center gap-2">
            <button type="button" onClick={onReset} className="inline-flex h-9 items-center rounded-[6px] border border-border-strong bg-card px-4 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus">
              再报一单
            </button>
            <Link href="/sales/orders" className="inline-flex h-9 items-center rounded-[6px] bg-primary px-4 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus">
              查看我的订单
            </Link>
          </div>
        </section>
      </div>
  );
}

export function NewOrderAside({
  form,
  submitted,
}: {
  form: NewOrderPreviewForm;
  submitted: boolean;
}) {
  return (
        <aside className="flex min-w-0 flex-col gap-3.5">
          <section className="rounded-[10px] border border-primary-border bg-card">
            <div className="border-b border-primary-border/70 px-3.5 py-3">
              <h2 className="text-[11px] font-semibold text-foreground">预约单预览</h2>
              <p className="mt-0.5 text-[8.5px] text-muted-foreground">提交后生成预约单号，签单确认后生成 JK 编号</p>
            </div>
            <div className="px-3.5 py-3">
              <div className="space-y-0">
                <PreviewRow label="编号" value="提交后生成" muted />
                <PreviewRow label="主贷人" value={form.clientName || "—"} />
                <PreviewRow label="门店" value={form.store} />
                <PreviewRow label="销售" value={form.sales} />
                <PreviewRow label="合同价" value={`${formatWan(Number(form.contractAmount))} 万`} />
                <PreviewRow label="贷款" value={`${formatWan(Number(form.amount))} 万`} />
                <PreviewRow label="首付" value={`${formatWan(Math.max(0, Number(form.contractAmount) - Number(form.amount)))} 万`} />
                <PreviewRow label="贷款方式" value={`${form.loanMethod} · ${form.loanCount}`} />
                <PreviewRow label="意向银行" value={form.intentBank === "暂不确定" ? "暂不确定" : bankName(form.intentBank)} />
                <PreviewRow label="监管" value={form.supervision} />
                <PreviewRow label="状态" value="待提交" badge />
              </div>
            </div>
          </section>

          <section className="rounded-[9px] border border-border bg-card px-3.5 py-3.5">
            <h2 className="text-[11px] font-semibold text-foreground">提交须知</h2>
            <ul className="mt-2 space-y-1.5 text-[9px] leading-[1.55] text-muted-foreground">
              <li>· 预约单不锁定银行政策与成本，派单后由跟单人确认。</li>
              <li>· 需在预计签单时间前完成线下确认，逾期需重新预约。</li>
              <li>· 资料可后补，缺失婚姻证明/房产证可能影响签单。</li>
              <li>· 客户信息仅用于本次按揭服务，演示数据已脱敏。</li>
            </ul>
          </section>

          <section className="rounded-[9px] border border-border bg-card px-3.5 py-3.5">
            <h2 className="text-[11px] font-semibold text-foreground">我的本月</h2>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              <MiniMetric label="报单" value="12" />
              <MiniMetric label="已签单" value="8" />
              <MiniMetric label="待派单" value={submitted ? "3" : "2"} />
            </div>
          </section>

          <section className="rounded-[9px] border border-border bg-card px-3.5 py-3.5">
            <h2 className="text-[11px] font-semibold text-foreground">需要帮助？</h2>
            <p className="mt-1.5 text-[9px] text-muted-foreground">联系跟单人唐思远</p>
            <p className="mt-1 text-[11px] font-semibold text-foreground">021-6288 3300</p>
            <p className="text-[8.5px] text-muted-foreground">工作日 9:00–18:00</p>
          </section>

          <div className="rounded-[9px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2.5 text-[9px] leading-[1.55] text-[#8a5300]">
            T# 演示：门店/经纪人新增、资料上传与报单提交仅保存在本机浏览器，未写入后端。
          </div>
        </aside>
  );
}

export function FormSection({ index, title, hint, children }: { index: number; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[10px] border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-divider px-4 py-3">
        <span className="flex size-5 items-center justify-center rounded-full bg-primary-soft text-[9px] font-semibold text-primary-text">{index}</span>
        <h2 className="text-[12px] font-semibold text-foreground">{title}</h2>
        <span className="ml-auto text-[9px] text-muted-foreground">{hint}</span>
      </div>
      <div className="flex flex-col gap-3 px-4 py-3.5">{children}</div>
    </section>
  );
}

export function Segment({ options, value, onChange }: { options: readonly string[]; value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex rounded-[7px] bg-[#f7f4f1] p-0.5" role="radiogroup">
      {options.map((item) => (
        <button
          key={item}
          type="button"
          role="radio"
          aria-checked={value === item}
          onClick={() => onChange(item)}
          className={cn(
            "h-8 flex-1 rounded-[6px] px-2 text-[10px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary-focus",
            value === item ? "border border-primary-border bg-card font-semibold text-primary-text" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {item}
        </button>
      ))}
    </div>
  );
}

export function InlineAdd({
  title,
  fields,
  error,
  onCancel,
  onConfirm,
  confirmText,
}: {
  title: string;
  fields: React.ReactNode;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
  confirmText: string;
}) {
  return (
    <div className="rounded-[7px] border border-primary-border bg-[#fffafa] p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[10px] font-semibold text-foreground">{title}</p>
        <button type="button" onClick={onCancel} aria-label={`取消${title}`} className="text-muted-foreground hover:text-foreground">
          <X aria-hidden="true" className="size-3.5" />
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        {fields}
        <button type="button" onClick={onConfirm} className="inline-flex h-[34px] items-center justify-center gap-1 rounded-[6px] bg-primary px-3 text-[10px] font-semibold whitespace-nowrap text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus">
          <Plus aria-hidden="true" className="size-3" />
          {confirmText}
        </button>
      </div>
      {error ? <p className="mt-1 text-[10px] text-destructive">{error}</p> : null}
    </div>
  );
}

function PreviewRow({ label, value, muted = false, badge = false }: { label: string; value: string; muted?: boolean; badge?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-divider-users/70 py-[6px] text-[9.5px] last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      {badge ? (
        <span className="inline-flex h-[18px] items-center gap-1 rounded-full bg-[#fdf3df] px-1.5 text-[8.5px] font-medium text-[#8a5300]"><span className="size-1 rounded-full bg-current" />{value}</span>
      ) : (
        <span className={cn("text-right font-medium", muted ? "text-muted-foreground" : "text-foreground")}>{value}</span>
      )}
    </div>
  );
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[6px] bg-[#fbf9f7] px-2 py-1.5 text-center">
      <p className="text-[14px] font-semibold text-foreground">{value}</p>
      <p className="text-[8px] text-muted-foreground">{label}</p>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[8.5px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-[10.5px] font-medium text-foreground">{value}</p>
    </div>
  );
}
