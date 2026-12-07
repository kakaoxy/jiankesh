"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, CircleAlert, ShieldCheck } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Checkbox, Field, Input, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
  KV,
  OrderLoadState,
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  RailCard,
  SectionTitle,
  SuccessBanner,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { OrderAttachmentSlots, OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { disbursementRequest, toYuan, type ApiOrderDisbursement } from "@/lib/orders/api";
import { bankBranchLabel, CONFIRM_LABELS, CONFIRM_TONES, formatWan, todayISO } from "@/lib/orders/presentation";
import { canPerform, hasPendingReassignment, orderPhase, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { Order } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

type FieldErrors = Partial<Record<"date" | "amount" | "checklist" | "note", string>>;

const DISBURSED_SLOTS = ATTACHMENT_CATEGORIES.disbursed.map((category) => ({
  stage: "disbursed" as const,
  category,
}));

type FormState = {
  date: string;
  amount: string;
  note: string;
  checklist: [boolean, boolean, boolean];
};

const SERVER_FIELDS: Record<string, keyof FieldErrors> = {
  disbursement_date: "date",
  disbursement_amount: "amount",
  disbursement_note: "note",
};

function initialForm(order: Order): FormState {
  const approved = order.approvedAmount ?? order.approval?.amount ?? 0;
  return {
    date: order.disbursement?.date ?? todayISO(),
    amount: String(order.disbursement?.amount ?? approved),
    note: order.disbursement?.note ?? "",
    checklist: order.disbursement?.checklist ?? [false, false, false],
  };
}

export function DisbursementScreen({ orderKey }: { orderKey: string }) {
  const { status, order, error, refresh } = useOrderDetail(orderKey);
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();
  const [draft, setDraft] = useState<{ key: string; form: FormState } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  if (status !== "ready" || !order) {
    return (
      <OrderLoadState
        status={status === "ready" ? "not_found" : status}
        error={error}
        onRetry={() => void refresh()}
        backHref="/orders"
      />
    );
  }

  const approved = order.approvedAmount ?? order.approval?.amount ?? 0;
  const canDisburse = canPerform(order, "disburse");
  const approvedResult = order.approvalResult === "approved";
  const pendingReassignment = hasPendingReassignment(order);
  const disbursed = order.stage === "disbursed" || order.stage === "done";
  const condition = order.approval?.condition;
  const approvalDate = order.approval?.date ?? "";
  const financeNo = order.financeOrderNo ?? "—";
  const orderId = order.id;
  const confirm = order.businessConfirm ?? "pending";
  const confirmInfo = CONFIRM_LABELS[confirm];

  if (!order.orderNo || !approvedResult) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">尚无审批通过记录</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {order.approvalResult === "rejected"
            ? "当前审批结果为未通过；请先重新登记为审批通过，再登记银行放款。"
            : "请先登记贷款合同审批通过结果，再登记银行放款。"}
        </p>
        <Link
          href={order.orderNo ? `/orders/${order.key}/approval` : `/orders/${order.key}/sign-confirm`}
          className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline"
        >
          {order.orderNo ? "前往登记审批" : "前往签单确认"}
        </Link>
      </div>
    );
  }

  const form = draft && draft.key === order.key ? draft.form : initialForm(order);
  const patch = (next: Partial<FormState>) =>
    setDraft({ key: order.key, form: { ...form, ...next } });

  const amountValue = Number(form.amount) || 0;
  const diff = amountValue - approved;
  const mismatch = amountValue > 0 && Math.abs(diff) > 0.009;

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!form.date) next.date = "请选择放款日期";
    else if (form.date > todayISO()) next.date = "放款日期不得晚于今天";
    else if (approvalDate && form.date < approvalDate) next.date = "放款日期不得早于审批通过日期";
    if (!form.amount || amountValue <= 0) next.amount = "放款金额必须大于 0";
    if (!mismatch && !form.checklist.every(Boolean)) next.checklist = "请完成全部核对项后再提交";
    if (mismatch && !form.note.trim()) next.note = "放款金额与审批金额不一致时，备注必填";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit() {
    if (!validate()) return;
    const payload: ApiOrderDisbursement = {
      disbursement_date: form.date,
      disbursement_amount: toYuan(amountValue),
      disbursement_note: form.note || null,
    };
    const result = await run(() =>
      orderId ? disbursementRequest(orderId, payload) : Promise.reject(new Error("订单缺少内部编号，请刷新后重试。")),
    );
    if (result.ok) {
      await refresh();
      toast({ title: "放款已登记", description: "销售端与财务已同步，订单进入已放款状态。" });
      return;
    }
    if (result.reason === "busy") return;
    if (result.fieldErrors) {
      const mapped: FieldErrors = {};
      for (const [field, message] of Object.entries(result.fieldErrors)) {
        const local = SERVER_FIELDS[field];
        if (local) mapped[local] = message;
      }
      setErrors(mapped);
    }
  }

  const locked = !canDisburse && !disbursed;
  const readonlyNotice = disbursed
    ? "放款结果已登记，本页只读；可查看或补充本页放款资料。"
    : pendingReassignment
      ? "存在待审批的改派申请：改派结果确认前不能登记放款。"
      : orderPhase(order) === "cancelled"
        ? "订单已取消，不能登记放款。"
        : null;

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="DISBURSEMENT · 登记放款"
        title="登记放款"
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            <Pill tone={disbursed ? "green" : "amber"}>{disbursed ? "已放款 · 待归档" : "待登记放款"}</Pill>
            <span className="font-mono text-[11px] text-muted-foreground">{order.orderNo}</span>
          </>
        }
        description={`${order.clientName} · 实际审批 ${formatWan(approved)} 万 · 放款条件 ${condition ?? "—"} · 跟单 ${order.owner || "未分配"}`}
        actions={
          <Link
            href={`/orders/${order.key}`}
            className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
          >
            查看订单详情
          </Link>
        }
        back={{ href: `/orders/${order.key}`, label: "返回订单详情" }}
      />

      <OrderStepper
        steps={[
          { label: "报单", hint: "预约已提交", state: "done" },
          { label: "派单", hint: "机构已分配", state: "done" },
          { label: "签单确认", hint: "订单已成立", state: "done" },
          { label: "贷款合同审批", hint: "审批已通过", state: "done" },
          {
            label: "放款",
            hint: disbursed ? "已放款" : pendingReassignment ? "改派审批中" : "登记中",
            state: disbursed ? "done" : canDisburse ? "on" : "todo",
          },
          {
            label: "完结归档",
            hint: order.stage === "done" ? "已归档" : confirm === "confirmed" ? "可完结" : "待业务确认",
            state: order.stage === "done" ? "done" : "todo",
          },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {disbursed ? (
            <SuccessBanner
              title="放款已登记 · 订单进入已放款"
              description={
                <>
                  ¥{formatWan(order.disbursement?.amount ?? amountValue)} 万已于 {order.disbursement?.date ?? form.date} 登记；销售端与财务已同步。
                  业务确认仍为<strong className="font-semibold">{confirmInfo}</strong>
                  {confirm === "pending" ? "，不阻塞放款，但会锁定归档、结算与绩效。" : "。"}
                </>
              }
            >
              <Link
                href={`/sales/orders/${order.key}`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                查看业务确认
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </SuccessBanner>
          ) : null}

          {readonlyNotice ? (
            <div className="rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[10px] leading-[1.55] text-muted-foreground">
              {readonlyNotice}
            </div>
          ) : null}

          {submitError ? <WarningBanner>{submitError}</WarningBanner> : null}

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={1} title="客户信息" hint="核对客户身份 · 补充放款材料" />
              <InfoGrid
                columns={3}
                items={[
                  { label: "主贷人", value: order.clientName || "未登记" },
                  { label: "证件号码", value: order.clientIdCard || "未登记" },
                  { label: "手机号码", value: order.clientPhone || "—" },
                ]}
              />
              <div className="border-t border-divider-users pt-4">
                <OrderAttachmentSlots
                  orderId={order.id}
                  attachments={order.attachments}
                  groups={[{ title: "放款资料", slots: DISBURSED_SLOTS }]}
                  canUpload={canPerform(order, "upload_attachment")}
                  onUploaded={() => {
                    void refresh();
                  }}
                  hint="支持收件收据、新产证、产调、抵押证及其他材料；单文件不超过 10MB。"
                />
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={2} title="放款信息" hint="以银行回单为准" />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="放款日期" htmlFor="disbursement-date" required error={errors.date}>
                  <Input
                    id="disbursement-date"
                    type="date"
                    value={form.date}
                    max={todayISO()}
                    min={approvalDate || undefined}
                    disabled={locked}
                    onChange={(event) => {
                      patch({ date: event.target.value });
                      setErrors((current) => ({ ...current, date: undefined }));
                    }}
                    aria-invalid={Boolean(errors.date)}
                  />
                </Field>
                <Field label="放款条件" htmlFor="disbursement-condition" description="来自审批登记 · 只读">
                  <div
                    id="disbursement-condition"
                    className="flex h-[38px] items-center rounded-[6px] border border-border bg-secondary px-3 text-xs text-foreground"
                  >
                    {condition ?? "未登记"} · {condition === "收件收据放款" ? "需核验收件收据编号" : condition === "新产证放款" ? "需取得新产证并完成抵押登记" : "以审批登记为准"}
                  </div>
                </Field>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">
                  实际放款金额 <span className="text-primary-text">*</span>
                </p>
                <div className="flex items-stretch">
                  <Input
                    id="disbursement-amount"
                    type="number"
                    min={0}
                    step={1}
                    value={form.amount}
                    disabled={locked}
                    onChange={(event) => {
                      patch({ amount: event.target.value });
                      setErrors((current) => ({ ...current, amount: undefined, note: undefined }));
                    }}
                    aria-label="实际放款金额（万元）"
                    aria-invalid={Boolean(errors.amount)}
                    className="h-12 rounded-r-none text-[20px] font-semibold"
                  />
                  <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-4 text-[12px] font-medium text-muted-foreground">
                    万
                  </span>
                </div>
                {errors.amount ? <p className="mt-1 text-[11px] text-destructive">{errors.amount}</p> : null}
                <div className="mt-2 rounded-[8px] bg-[#fbf9f7] px-3 py-2.5">
                  <InfoGrid
                    columns={3}
                    items={[
                      { label: "审批金额", value: `${formatWan(approved)} 万` },
                      { label: "实际放款", value: `${formatWan(amountValue)} 万` },
                      {
                        label: "差额",
                        value: `${diff > 0 ? "+" : ""}${formatWan(diff)} 万`,
                        hint: mismatch ? "需备注说明" : "与审批一致",
                      },
                    ]}
                  />
                </div>
                {mismatch ? (
                  <div className="mt-2 flex items-start gap-2 rounded-[7px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2 text-[10px] leading-[1.55] text-[#8a5300]">
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    放款金额与审批金额不一致：请核对银行回单，并在备注中说明差额原因；第 3 项核对将标记为异常。
                  </div>
                ) : null}
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={3} title="放款核对" hint="逐项确认后才能提交" />
              <div className="space-y-2">
                <CheckRow
                  checked={form.checklist[0]}
                  disabled={locked}
                  onChange={(checked) => patch({ checklist: [checked, form.checklist[1], form.checklist[2]] })}
                  label="已收到银行放款回单"
                  hint="回单金额、日期与本次登记一致"
                />
                <CheckRow
                  checked={form.checklist[1]}
                  disabled={locked}
                  onChange={(checked) => patch({ checklist: [form.checklist[0], checked, form.checklist[2]] })}
                  label="收件收据编号已核验"
                  hint="与放款条件对应的材料"
                />
                <CheckRow
                  checked={mismatch ? false : form.checklist[2]}
                  disabled={mismatch || locked}
                  onChange={(checked) => patch({ checklist: [form.checklist[0], form.checklist[1], checked] })}
                  label="放款金额已与审批金额核对"
                  hint={mismatch ? "不一致 · 待人工复核，本次提交将记录异常" : "金额一致"}
                  tone={mismatch ? "error" : "default"}
                />
              </div>
              {errors.checklist ? <p className="text-[11px] text-destructive">{errors.checklist}</p> : null}
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={4} title="备注" hint={mismatch ? "金额不一致时必填" : "选填 · 销售与财务可见"} />
              <Field
                label="放款备注"
                htmlFor="disbursement-note"
                required={mismatch}
                error={errors.note}
                description={`最多 200 字 · ${form.note.length}/200`}
              >
                <Textarea
                  id="disbursement-note"
                  maxLength={200}
                  rows={3}
                  value={form.note}
                  disabled={locked}
                  onChange={(event) => {
                    patch({ note: event.target.value });
                    setErrors((current) => ({ ...current, note: undefined }));
                  }}
                  placeholder={mismatch ? "必填：请说明放款金额与审批金额不一致的原因。" : "记录放款到账情况、凭证编号或与销售的沟通结论。"}
                  aria-invalid={Boolean(errors.note)}
                />
              </Field>
            </div>
          </OrderPanel>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">
              {disbursed ? (
                "放款已登记，页面内容只读。"
              ) : pendingReassignment ? (
                "改派审批中：结果确认前不能登记放款。"
              ) : locked ? (
                "当前订单不可登记放款。"
              ) : (
                <>
                  提交后订单进入<strong className="font-semibold text-foreground">已放款</strong>，并同步销售端与财务。
                </>
              )}
            </p>
            <div className="flex gap-2">
              <Link
                href={`/orders/${order.key}`}
                className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                返回详情
              </Link>
              <ActionButton onClick={submit} disabled={locked || submitting}>
                {submitting ? "提交中…" : disbursed ? "已登记" : "提交放款登记"}
              </ActionButton>
            </div>
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-3.5">
          <RailCard title="订单摘要">
            <div className="space-y-0">
              <KV label="订单编号">
                <span className="font-mono">{order.orderNo}</span>
              </KV>
              <KV label="主贷人">{order.clientName}{order.loanCount ? ` · ${order.loanCount}` : ""}</KV>
              <KV label="签单机构">{bankBranchLabel(order.bankShort, order.branch) || "未登记"}</KV>
              <KV label="申请 / 审批">{formatWan(order.amount)} / {formatWan(approved)} 万</KV>
              <KV label="放款条件">{condition ?? "—"}</KV>
              <KV label="财务订单">
                <span className="font-mono">{financeNo}</span>
              </KV>
              <KV label="放款状态">
                {disbursed ? (
                  <span className="text-[#016630]">已登记 · {order.disbursement?.date ?? "—"}</span>
                ) : (
                  <span className="text-[#8a5300]">{pendingReassignment ? "改派审批中" : "未登记"}</span>
                )}
              </KV>
            </div>
          </RailCard>

          <OrderAttachmentsRail order={order} />

          <RailCard title="业务确认待复核">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-medium text-foreground">复核人 {order.sales}</p>
                <p className="mt-0.5 text-[9px] text-muted-foreground">实际审批 {formatWan(approved)} 万 · 成本 {formatWan(order.costAmount ?? 0)} 元</p>
              </div>
              <Pill tone={CONFIRM_TONES[confirm]}>{confirmInfo}</Pill>
            </div>
            <p className="mt-2 text-[9px] leading-[1.55] text-muted-foreground">
              {confirm === "confirmed"
                ? "销售已确认，归档、结算与绩效已解锁。"
                : "未确认不阻塞放款，但会锁定归档、结算与绩效；可提醒销售复核。"}
            </p>
          </RailCard>

          <RailCard title="提交后影响">
            <ol className="space-y-2.5 text-[9.5px] leading-[1.5] text-muted-foreground">
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                订单状态更新为“已放款”，销售端“放款与完结”节点变为已完成。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                财务订单记录实际放款金额与日期，用于回款匹配。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                金额与审批不一致时保留异常标记，进入财务人工复核。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                归档与结算仍取决于销售业务确认结果。
              </li>
            </ol>
          </RailCard>

          <RailCard title="登记口径">
            <ul className="space-y-1.5 text-[9px] leading-[1.5] text-muted-foreground">
              <li>· 放款日期不得晚于今天，不得早于审批通过日期。</li>
              <li>· 金额以银行回单为准，精确到元，页面以万元展示。</li>
              <li>· 收件收据放款必须在放款前核验收件编号。</li>
              <li>· 待审批的改派申请会阻塞放款登记；改派通过后需重新签单确认。</li>
            </ul>
          </RailCard>

          <WarningBanner>
            放款登记会写入订单与财务订单，并同步销售端；银行回单等附件可在本页放款资料上传。
          </WarningBanner>
        </aside>
      </div>
    </div>
  );
}

function CheckRow({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
  tone = "default",
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint: string;
  disabled?: boolean;
  tone?: "default" | "error";
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-[8px] border px-3 py-2.5",
        disabled ? "cursor-not-allowed border-[#f5b5b5] bg-[#fff9f8]" : "border-border bg-card hover:border-border-hover",
        tone === "error" && "border-[#f5b5b5] bg-[#fff9f8]",
      )}
    >
      <Checkbox checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span className="min-w-0">
        <span className={cn("block text-[10.5px] font-medium", tone === "error" ? "text-[#990000]" : "text-foreground")}>{label}</span>
        <span className="mt-0.5 block text-[9px] text-muted-foreground">{hint}</span>
      </span>
      {checked ? <ShieldCheck aria-hidden="true" className="ml-auto mt-0.5 size-3.5 shrink-0 text-[#059669]" /> : null}
    </label>
  );
}
