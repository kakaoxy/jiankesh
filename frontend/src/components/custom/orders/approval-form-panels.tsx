"use client";

import Link from "next/link";
import { Calculator, CheckCircle2, CircleAlert } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Textarea } from "@/components/custom/form-controls";
import {
  InfoGrid,
  OrderPanel,
  SectionTitle,
} from "@/components/custom/orders/order-ui";
import { OrderAttachmentSlots } from "@/components/custom/orders/order-attachment-slots";
import { APPROVAL_CONDITIONS } from "@/lib/orders/options";
import { formatWan, todayISO } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";
import { cn } from "@/lib/utils";
import {
  APPROVAL_SLOTS,
  type FieldErrors,
  type FormState,
} from "@/components/custom/orders/approval-form";

export function ApprovalFormPanels({
  order,
  form,
  errors,
  patch,
  clearErrors,
  resetErrors,
  canRegister,
  canUpload,
  isCombo,
  amountValue,
  appliedCommercial,
  approvalCommercial,
  appliedHint,
  approvalHint,
  diff,
  diffPercent,
  quickAmounts,
  submitting,
  registered,
  rejectedBefore,
  refresh,
  submit,
}: {
  order: Order;
  form: FormState;
  errors: FieldErrors;
  patch: (next: Partial<FormState>) => void;
  clearErrors: (keys: (keyof FieldErrors)[]) => void;
  resetErrors: () => void;
  canRegister: boolean;
  canUpload: boolean;
  isCombo: boolean;
  amountValue: number;
  appliedCommercial: number;
  approvalCommercial: number;
  appliedHint: string;
  approvalHint: string;
  diff: number;
  diffPercent: number;
  quickAmounts: number[];
  submitting: boolean;
  registered: boolean;
  rejectedBefore: boolean;
  refresh: () => Promise<Order | undefined>;
  submit: () => void | Promise<void>;
}) {
  return (
    <>
      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={1} title="签单机构" hint="签单时锁定 · 审批材料可在此上传" />
          <InfoGrid
            columns={3}
            items={[
              { label: "签单银行", value: order.bankFull || "未登记" },
              { label: "支行", value: order.branch || "—" },
              { label: "信贷员", value: order.officer || "未分配" },
            ]}
          />
          <div className="border-t border-divider-users pt-4">
            <OrderAttachmentSlots
              orderId={order.id}
              attachments={order.attachments}
              groups={[{ title: "审批资料", slots: APPROVAL_SLOTS }]}
              canUpload={canUpload}
              onUploaded={() => {
                void refresh();
              }}
              hint="支持登记证书、贷款合同及其他材料；单文件不超过 50MB。"
            />
          </div>
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={2} title="审批结果" hint="审批通过 / 未通过均保留订单" />
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="审批结果">
            <ChoiceCard
              checked={form.passed}
              disabled={!canRegister}
              onClick={() => {
                patch({ passed: true });
                resetErrors();
              }}
              title="审批通过"
              description="银行已出具批复，登记实际审批金额与放款条件。"
              icon={<CheckCircle2 aria-hidden="true" className="size-4" />}
            />
            <ChoiceCard
              checked={!form.passed}
              disabled={!canRegister}
              onClick={() => {
                patch({ passed: false });
                resetErrors();
              }}
              title="审批未通过"
              description="金额记为 0，订单保留；成本与案件材料不自动清空。"
              icon={<CircleAlert aria-hidden="true" className="size-4" />}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={form.passed ? "审批通过日期" : "审批未通过日期"}
              htmlFor="approval-date"
              required
              error={errors.date}
            >
              <Input
                id="approval-date"
                type="date"
                value={form.date}
                min={order.signDate || undefined}
                max={todayISO()}
                disabled={!canRegister}
                onChange={(event) => {
                  patch({ date: event.target.value });
                  clearErrors(["date"]);
                }}
                aria-invalid={Boolean(errors.date)}
              />
            </Field>
            <Field label="再次确认银行" htmlFor="approval-bank" required={form.passed} error={errors.bank}>
              <Input
                id="approval-bank"
                value={form.bank}
                disabled={!canRegister}
                onChange={(event) => {
                  patch({ bank: event.target.value });
                  clearErrors(["bank"]);
                }}
                placeholder="填写银行及支行"
                aria-invalid={Boolean(errors.bank)}
              />
            </Field>
          </div>
          {!form.passed ? (
            <div className="rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[12px] leading-[1.55] text-muted-foreground">
              审批未通过时实际审批金额按 0 登记，订单不取消；如需终止订单，请走独立取消流程并填写原因。
            </div>
          ) : null}
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={3} title="实际审批金额" hint="商贷为主 · 与申请商贷对比 · 万元" />
          <div className={cn("grid gap-4", form.passed ? "sm:grid-cols-[minmax(0,1fr)_280px]" : "")}>
            <div>
              {isCombo ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="商贷审批金额（万元）" htmlFor="approval-commercial" error={errors.commercialAmount}>
                    <Input
                      id="approval-commercial"
                      type="number"
                      min={0}
                      step={1}
                      value={form.passed ? form.commercialAmount : "0"}
                      disabled={!canRegister || !form.passed}
                      onChange={(event) => {
                        patch({ commercialAmount: event.target.value });
                        clearErrors(["commercialAmount", "amount"]);
                      }}
                      aria-invalid={Boolean(errors.commercialAmount)}
                    />
                  </Field>
                  <Field label="公积金审批金额（万元）" htmlFor="approval-fund" error={errors.fundAmount}>
                    <Input
                      id="approval-fund"
                      type="number"
                      min={0}
                      step={1}
                      value={form.passed ? form.fundAmount : "0"}
                      disabled={!canRegister || !form.passed}
                      onChange={(event) => {
                        patch({ fundAmount: event.target.value });
                        clearErrors(["fundAmount", "amount"]);
                      }}
                      aria-invalid={Boolean(errors.fundAmount)}
                    />
                  </Field>
                  <p className="text-[12px] text-muted-foreground sm:col-span-2">
                    合计 {formatWan(amountValue)} 万，审批总额自动生成
                    {errors.amount ? (
                      <span className="ml-2 font-medium text-destructive">{errors.amount}</span>
                    ) : null}
                  </p>
                </div>
              ) : (
                <div className="flex items-stretch">
                  <Input
                    id="approval-amount"
                    type="number"
                    min={0}
                    step={1}
                    value={form.passed ? form.amount : "0"}
                    disabled={!canRegister || !form.passed}
                    onChange={(event) => {
                      patch({ amount: event.target.value });
                      clearErrors(["amount"]);
                    }}
                    aria-label={
                      order.loanMethod === "商贷"
                        ? "实际审批商贷（万元）"
                        : order.loanMethod === "公积金"
                          ? "实际审批公积金（万元）"
                          : "实际审批金额（万元）"
                    }
                    className="h-12 rounded-r-none text-[18px] font-semibold"
                    aria-invalid={Boolean(errors.amount)}
                  />
                  <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-4 text-[13px] font-medium text-muted-foreground">
                    万
                  </span>
                </div>
              )}
              {!isCombo && errors.amount ? (
                <p className="mt-1 text-[13px] text-destructive">{errors.amount}</p>
              ) : null}
              {!isCombo ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[12px] text-muted-foreground">快捷：</span>
                {quickAmounts.map((item) => (
                  <button
                    key={item}
                    type="button"
                    disabled={!canRegister || !form.passed}
                    onClick={() => patch({ amount: String(item) })}
                    className={cn(
                      "h-7 rounded-[6px] border px-2 text-[12px] font-medium disabled:opacity-40",
                      Number(form.amount) === item
                        ? "border-primary-border bg-primary-soft text-primary-text"
                        : "border-border bg-card text-muted-foreground hover:border-border-hover",
                    )}
                  >
                    {item} 万
                  </button>
                ))}
              </div>
              ) : null}
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-[8px] bg-surface-raised p-3">
              <Compare
                label="申请商贷"
                value={formatWan(appliedCommercial)}
                tone="muted"
                hint={appliedHint || undefined}
              />
              <Compare
                label="审批商贷"
                value={form.passed ? formatWan(approvalCommercial) : "0"}
                tone="strong"
                hint={approvalHint || undefined}
              />
              <Compare
                label="商贷差额"
                value={`${diff > 0 ? "+" : ""}${formatWan(diff)}`}
                tone={diff < 0 ? "negative" : diff > 0 ? "positive" : "muted"}
                hint={form.passed ? `${diffPercent > 0 ? "+" : ""}${diffPercent.toFixed(1)}%` : "未通过"}
              />
            </div>
          </div>
          <p className="flex items-start gap-1.5 text-[12px] leading-[1.5] text-muted-foreground">
            <Calculator aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
            实际审批金额以银行批复为准；与申请金额的差额仅用于业务确认，不修改原申请金额。返佣为签单政策预估，放款登记后按商贷放款额重算结算。
          </p>
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={4} title="放款条件" hint="决定放款前需核验的材料" />
          <div
            id="approval-condition"
            tabIndex={-1}
            className="grid gap-2 rounded-[8px] sm:grid-cols-2 focus-visible:outline-2 focus-visible:outline-primary-focus"
            role="radiogroup"
            aria-label="放款条件"
            aria-invalid={Boolean(errors.condition)}
            aria-describedby={errors.condition ? "approval-condition-error" : undefined}
          >
            {APPROVAL_CONDITIONS.map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={form.condition === item}
                disabled={!canRegister}
                onClick={() => {
                  patch({ condition: item });
                  clearErrors(["condition"]);
                }}
                className={cn(
                  "rounded-[8px] border p-3 text-left focus-visible:outline-2 focus-visible:outline-primary-focus disabled:opacity-60",
                  form.condition === item ? "border-primary bg-primary-soft/40" : "border-border bg-card hover:border-border-hover",
                )}
              >
                <span className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                  <span
                    className={cn(
                      "flex size-3.5 items-center justify-center rounded-full border",
                      form.condition === item ? "border-primary" : "border-border-strong",
                    )}
                  >
                    {form.condition === item ? <span className="size-1.5 rounded-full bg-primary" /> : null}
                  </span>
                  {item}
                </span>
                <span className="mt-1 block text-[12px] leading-[1.5] text-muted-foreground">
                  {item === "收件收据放款"
                    ? "放款前需收到银行收件收据并核验收件编号；常见于先放款后补材料。"
                    : "放款前需取得新产证并完成抵押登记；放款周期通常更长。"}
                </span>
              </button>
            ))}
          </div>
          {errors.condition ? (
            <p id="approval-condition-error" role="alert" className="text-[13px] text-destructive">
              {errors.condition}
            </p>
          ) : null}
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={5} title="备注" hint="选填 · 销售与财务可见" />
          <Field label="审批备注" htmlFor="approval-note" description={`最多 200 字 · ${form.note.length}/200`}>
            <Textarea
              id="approval-note"
              maxLength={200}
              rows={3}
              value={form.note}
              disabled={!canRegister}
              onChange={(event) => patch({ note: event.target.value })}
              placeholder="记录银行批复要点、放款前需补的材料或与销售的沟通结论。"
            />
          </Field>
        </div>
      </OrderPanel>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-4 py-3">
        <p className="text-[12px] text-muted-foreground">
          {!canRegister
            ? "当前订单不处于可登记审批的阶段，结果只读。"
            : form.passed
              ? "提交后订单状态变为贷款合同审批通过，等待销售复核业务确认。"
              : "提交后按审批未通过登记，订单保留。"}
        </p>
        <div className="flex gap-2">
          <Link
            href={`/orders/${order.key}`}
            className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3.5 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
          >
            返回详情
          </Link>
          <ActionButton onClick={() => void submit()} disabled={!canRegister || submitting}>
            {submitting ? "提交中…" : registered ? "已登记" : rejectedBefore ? "重新登记审批结果" : "提交审批结果"}
          </ActionButton>
        </div>
      </div>
    </>
  );
}

function ChoiceCard({
  checked,
  disabled,
  onClick,
  title,
  description,
  icon,
}: {
  checked: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
  description: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex items-start gap-2.5 rounded-[8px] border p-3 text-left focus-visible:outline-2 focus-visible:outline-primary-focus disabled:opacity-60",
        checked ? "border-primary bg-primary-soft/40" : "border-border bg-card hover:border-border-hover",
      )}
    >
      <span className={cn("mt-0.5 shrink-0", checked ? "text-primary-text" : "text-muted-foreground")}>{icon}</span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
          {title}
          {checked ? <span className="size-1.5 rounded-full bg-primary" /> : null}
        </span>
        <span className="mt-0.5 block text-[12px] leading-[1.5] text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}

function Compare({ label, value, tone, hint }: { label: string; value: string; tone: "muted" | "strong" | "negative" | "positive"; hint?: string }) {
  return (
    <div>
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-[14px] font-semibold",
          tone === "negative" && "text-primary-text",
          tone === "positive" && "text-pill-green-ink",
          tone === "strong" && "text-foreground",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {value}
      </p>
      {hint ? <p className="text-[12px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
