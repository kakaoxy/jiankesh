"use client";

import Link from "next/link";
import { Check, ChevronLeft } from "lucide-react";

import { cn } from "@/lib/utils";
import { MARRIAGES, WORK_TYPES } from "@/lib/orders/options";
import { formatWan } from "@/lib/orders/presentation";
import type { Marriage, Order, WorkType } from "@/lib/orders/types";
import { Field, Input, Select } from "@/components/custom/form-controls";
import { OrderAttachmentSlots, type AttachmentSlot, type PendingAttachment } from "@/components/custom/orders/order-attachment-slots";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";

export type NewOrderPreviewForm = {
  clientName: string;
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
            <Summary label="意向银行" value={intentBank || "—"} />
            <Summary label="当前状态" value="待派单" />
          </div>
          <p className="mx-auto mt-4 max-w-[440px] text-[9px] leading-[1.6] text-muted-foreground">
            预约单不生成正式订单编号；签单确认后才会生成 JK 编号并锁定政策快照。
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
  storeName,
  salesName,
}: {
  form: NewOrderPreviewForm;
  storeName: string;
  salesName: string;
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
                <PreviewRow label="签单门店" value={storeName || "—"} />
                <PreviewRow label="销售" value={salesName || "—"} />
                <PreviewRow label="合同价" value={`${formatWan(Number(form.contractAmount))} 万`} />
                <PreviewRow label="贷款" value={`${formatWan(Number(form.amount))} 万`} />
                <PreviewRow label="首付" value={`${formatWan(Math.max(0, Number(form.contractAmount) - Number(form.amount)))} 万`} />
                <PreviewRow label="贷款方式" value={form.loanMethod ? `${form.loanMethod} · ${form.loanCount || "—"}` : "—"} />
                <PreviewRow label="意向银行" value={form.intentBank || "—"} />
                <PreviewRow label="监管情况" value={form.supervision || "—"} />
                <PreviewRow label="状态" value="待提交" badge />
              </div>
            </div>
          </section>

          <section className="rounded-[9px] border border-border bg-card px-3.5 py-3.5">
            <h2 className="text-[11px] font-semibold text-foreground">提交须知</h2>
            <ul className="mt-2 space-y-1.5 text-[9px] leading-[1.55] text-muted-foreground">
              <li>· 预约单不锁定银行政策与成本，派单后由跟单人确认。</li>
              <li>· 需在预计签单时间前完成线下确认，逾期需重新预约。</li>
              <li>· 报单资料可提交后在本页上传，也可由跟单在派单页补充。</li>
              <li>· 客户信息为选填，可在签单确认前补充，仅用于本次按揭服务。</li>
            </ul>
          </section>

          <div className="rounded-[9px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2.5 text-[9px] leading-[1.55] text-[#8a5300]">
            报单提交会写入订单服务；门店/经纪人来自商户模块。报单资料在提交成功后可选填上传，也可由跟单在派单页补充。
          </div>
        </aside>
  );
}

export function NewOrderHeader({
  salesName,
  storeName,
}: {
  salesName: string;
  storeName: string;
}) {
  return (
    <div>
      <Link href="/sales/orders" className="mb-3 inline-flex h-7 items-center gap-1 rounded-[6px] pr-2 text-[10px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus">
        <ChevronLeft aria-hidden="true" className="size-3.5" />
        我的订单
      </Link>
      <p className="text-[9px] font-semibold tracking-[0.18em] text-primary-text uppercase">NEW REPORT · 报单</p>
      <div className="mt-2 flex flex-wrap items-center gap-2.5">
        <h1 className="text-[25px] leading-none font-semibold tracking-[-0.02em] text-foreground">新建报单</h1>
        <span className="inline-flex h-[21px] items-center gap-1 rounded-full bg-[#fdf3df] px-2 text-[9px] font-medium text-[#8a5300]">
          <span className="size-1 rounded-full bg-current" />预约单 · 未生成编号
        </span>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        {salesName} · {storeName || "签单门店待选择"} · 提交后 2 小时内联系客户
      </p>
    </div>
  );
}

const NEW_ORDER_STAGES = ["提交报单", "分配签单银行", "签单确认", "审批与业务确认", "放款与完结"];

export function NewOrderStages() {
  return (
    <div className="flex items-center gap-0 overflow-x-auto rounded-[9px] border border-border bg-card px-3.5 py-2">
      {NEW_ORDER_STAGES.map((label, index) => (
        <div key={label} className="flex min-w-0 flex-1 items-center gap-2">
          <div className="flex min-w-[100px] items-start gap-1.5">
            <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[8px] font-semibold", index === 0 ? "bg-primary text-white" : "bg-secondary text-muted-foreground")}>
              {index + 1}
            </span>
            <span className={cn("text-[9.5px] leading-tight", index === 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {label}
              <span className="mt-0.5 block text-[8px] font-normal text-muted-foreground">{index === 0 ? "进行中" : "待处理"}</span>
            </span>
          </div>
          {index < 4 ? <span className="h-px min-w-3 flex-1 bg-border" /> : null}
        </div>
      ))}
    </div>
  );
}

export type CustomerInfoValues = {
  clientName: string;
  clientIdCard: string;
  clientPhone: string;
  marriage: Marriage | "";
  work: WorkType | "";
};

const REPORT_SLOTS = ATTACHMENT_CATEGORIES.dispatch.map((category) => ({
  stage: "dispatch" as const,
  category,
}));

export function CustomerInfoSection({
  value,
  errors,
  onChange,
  pending,
  canUpload,
  onPickPending,
  onRemovePending,
}: {
  value: CustomerInfoValues;
  errors: Partial<Record<keyof CustomerInfoValues, string>>;
  onChange: (patch: Partial<CustomerInfoValues>) => void;
  pending: PendingAttachment[];
  canUpload: boolean;
  onPickPending: (slot: AttachmentSlot, file: File) => void;
  onRemovePending: (id: string) => void;
}) {
  return (
    <FormSection index={3} title="客户信息" hint="选填 · 可在签单确认前补充">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="主贷人姓名" htmlFor="new-client" error={errors.clientName}>
          <Input id="new-client" value={value.clientName} onChange={(event) => onChange({ clientName: event.target.value })} aria-invalid={Boolean(errors.clientName)} />
        </Field>
        <Field label="证件号码" htmlFor="new-idcard" error={errors.clientIdCard}>
          <Input id="new-idcard" value={value.clientIdCard} onChange={(event) => onChange({ clientIdCard: event.target.value })} placeholder="310***********0000" aria-invalid={Boolean(errors.clientIdCard)} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="手机号" htmlFor="new-phone" error={errors.clientPhone}>
          <Input id="new-phone" value={value.clientPhone} onChange={(event) => onChange({ clientPhone: event.target.value })} placeholder="139****0000" aria-invalid={Boolean(errors.clientPhone)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="婚姻状况" htmlFor="new-marriage" error={errors.marriage}>
            <Select id="new-marriage" controlSize="form" value={value.marriage} onChange={(event) => onChange({ marriage: event.target.value as Marriage | "" })} aria-invalid={Boolean(errors.marriage)}>
              <option value="">请选择</option>
              {MARRIAGES.map((item) => <option key={item} value={item}>{item}</option>)}
            </Select>
          </Field>
          <Field label="工作性质" htmlFor="new-work" error={errors.work}>
            <Select id="new-work" controlSize="form" value={value.work} onChange={(event) => onChange({ work: event.target.value as WorkType | "" })} aria-invalid={Boolean(errors.work)}>
              <option value="">请选择</option>
              {WORK_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
            </Select>
          </Field>
        </div>
      </div>
      <div className="border-t border-divider-users pt-3">
        <p className="mb-2 text-[9px] font-medium tracking-[0.06em] text-muted-foreground">报单资料</p>
        <OrderAttachmentSlots
          groups={[{ slots: REPORT_SLOTS }]}
          canUpload={canUpload}
          pending={pending}
          onPickPending={onPickPending}
          onRemovePending={onRemovePending}
          hint="提交报单后自动上传；支持 JPG/PNG/WebP/PDF，单文件不超过 10MB。未上传资料可后续由跟单在派单页补充。"
        />
      </div>
    </FormSection>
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

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[8.5px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-[10.5px] font-medium text-foreground">{value}</p>
    </div>
  );
}
