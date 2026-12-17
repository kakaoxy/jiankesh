"use client";

import Link from "next/link";
import { CircleAlert, ShieldCheck } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Checkbox, Field, Input, Textarea } from "@/components/custom/form-controls";
import {
  InfoGrid,
  OrderPanel,
  SectionTitle,
} from "@/components/custom/orders/order-ui";
import { OrderAttachmentSlots } from "@/components/custom/orders/order-attachment-slots";
import { formatWan, todayISO, type SplitAmounts } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";
import {
  OTHER_DISBURSED_SLOTS,
  type FieldErrors,
  type FormState,
} from "@/components/custom/orders/disbursement-parts";

export function DisbursementFormPanels({
  order,
  form,
  errors,
  patch,
  clearErrors,
  isCombo,
  locked,
  disbursed,
  pendingReassignment,
  approvalSplit,
  approved,
  approvalCommercial,
  actualCommercial,
  actualHint,
  commercialDiff,
  mismatch,
  amountValue,
  approvalDate,
  condition,
  canUpload,
  refresh,
  submitting,
  submit,
}: {
  order: Order;
  form: FormState;
  errors: FieldErrors;
  patch: (next: Partial<FormState>) => void;
  clearErrors: (keys: (keyof FieldErrors)[]) => void;
  isCombo: boolean;
  locked: boolean;
  disbursed: boolean;
  pendingReassignment: boolean;
  approvalSplit: SplitAmounts;
  approved: number;
  approvalCommercial: number;
  actualCommercial: number;
  actualHint: string;
  commercialDiff: number;
  mismatch: boolean;
  amountValue: number;
  approvalDate: string;
  condition: string | undefined;
  canUpload: boolean;
  refresh: () => Promise<Order | undefined>;
  submitting: boolean;
  submit: () => void | Promise<void>;
}) {
  return (
    <>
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
              groups={[{ title: "放款资料", slots: OTHER_DISBURSED_SLOTS }]}
              canUpload={canUpload}
              onUploaded={() => {
                void refresh();
              }}
              hint="收件收据、新产证、产调、抵押证请在本页「过户资料维护」中维护；此处仅保留其他材料，单文件不超过 50MB。"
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
                  clearErrors(["date"]);
                }}
                aria-invalid={Boolean(errors.date)}
              />
            </Field>
            <Field label="放款条件" htmlFor="disbursement-condition" description="来自审批登记 · 只读">
              <div
                id="disbursement-condition"
                className="flex h-[38px] items-center rounded-[6px] border border-border bg-secondary px-3 text-xs text-foreground"
              >
                {condition ?? "未登记"} {condition === "收件收据放款" ? "· 需核验收件收据编号" : condition === "新产证放款" ? "· 需取得新产证并完成抵押登记" : "· 以审批登记为准"}
              </div>
            </Field>
          </div>

          <div>
            <p className="mb-1.5 text-[13px] font-medium text-foreground">
              实际放款金额（商贷为主） <span className="text-primary-text">*</span>
            </p>
            {isCombo ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="商贷放款金额（万元）" htmlFor="disbursement-commercial" error={errors.commercialAmount}>
                  <Input
                    id="disbursement-commercial"
                    type="number"
                    min={0}
                    step={1}
                    value={form.commercialAmount}
                    disabled={locked}
                    onChange={(event) => {
                      patch({ commercialAmount: event.target.value });
                      clearErrors(["commercialAmount", "note"]);
                    }}
                    aria-invalid={Boolean(errors.commercialAmount)}
                  />
                </Field>
                <Field label="公积金放款金额（万元）" htmlFor="disbursement-fund" error={errors.fundAmount}>
                  <Input
                    id="disbursement-fund"
                    type="number"
                    min={0}
                    step={1}
                    value={form.fundAmount}
                    disabled={locked}
                    onChange={(event) => {
                      patch({ fundAmount: event.target.value });
                      clearErrors(["fundAmount", "note"]);
                    }}
                    aria-invalid={Boolean(errors.fundAmount)}
                  />
                </Field>
                <p className="text-[12px] text-muted-foreground sm:col-span-2">
                  合计 {formatWan(amountValue)} 万，放款总额自动生成
                </p>
              </div>
            ) : (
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
                    clearErrors(["amount", "note"]);
                  }}
                  aria-label={
                    order.loanMethod === "商贷"
                      ? "实际放款商贷（万元）"
                      : order.loanMethod === "公积金"
                        ? "实际放款公积金（万元）"
                        : "实际放款金额（万元）"
                  }
                  aria-invalid={Boolean(errors.amount)}
                  className="h-12 rounded-r-none text-[18px] font-semibold"
                />
                <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-4 text-[13px] font-medium text-muted-foreground">
                  万
                </span>
              </div>
            )}
            {errors.amount ? <p className="mt-1 text-[13px] text-destructive">{errors.amount}</p> : null}
            <div className="mt-2 rounded-[8px] bg-surface-raised px-3 py-2.5">
              <InfoGrid
                columns={3}
                items={[
                  { label: "审批商贷", value: `${formatWan(approvalCommercial)} 万` },
                  {
                    label: "实际放款商贷",
                    value: `${formatWan(actualCommercial)} 万`,
                    hint: actualHint || undefined,
                  },
                  {
                    label: "商贷差额",
                    value: `${commercialDiff > 0 ? "+" : ""}${formatWan(commercialDiff)} 万`,
                    hint: mismatch ? "与审批金额不一致（可登记）" : "与审批金额一致",
                  },
                  {
                    label: "审批公积金",
                    value:
                      approvalSplit.fund === undefined
                        ? "—"
                        : `${formatWan(approvalSplit.fund)} 万`,
                    muted: true,
                  },
                  { label: "审批总额", value: `${formatWan(approved)} 万`, muted: true },
                  { label: "实际放款总额", value: `${formatWan(amountValue)} 万`, muted: true },
                ]}
              />
            </div>
            {mismatch ? (
              <div className="mt-2 flex items-start gap-2 rounded-[8px] border bg-pill-amber px-3 py-2 text-[12px] leading-[1.55] text-pill-amber-ink">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                放款金额与审批金额不一致（差额 {formatWan(amountValue - approved)} 万），将按实际放款金额登记；请核对银行回单后确认。
              </div>
            ) : null}
          </div>
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={3} title="放款核对" hint="核对银行回单后勾选确认" />
          <div className="space-y-2">
            <CheckRow
              id="disbursement-checklist"
              checked={form.checklist[2]}
              onChange={(checked) => patch({ checklist: [form.checklist[0], form.checklist[1], checked] })}
              label="已核对放款金额"
              hint="已核对银行回单"
            />
          </div>
          {errors.checklist ? <p className="text-[13px] text-destructive">{errors.checklist}</p> : null}
        </div>
      </OrderPanel>

      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={4} title="备注" hint="选填 · 销售与财务可见" />
          <Field
            label="放款备注"
            htmlFor="disbursement-note"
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
                clearErrors(["note"]);
              }}
              placeholder="记录放款到账情况、凭证编号或与销售的沟通结论。"
              aria-invalid={Boolean(errors.note)}
            />
          </Field>
        </div>
      </OrderPanel>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-4 py-3">
        <p className="text-[12px] text-muted-foreground">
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
            className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3.5 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
          >
            返回详情
          </Link>
          <ActionButton
            onClick={() => void submit()}
            disabled={locked || submitting || (!disbursed && !form.checklist[2])}
          >
            {submitting ? "提交中…" : disbursed ? "已登记" : "提交放款登记"}
          </ActionButton>
        </div>
      </div>
    </>
  );
}

function CheckRow({
  id,
  checked,
  onChange,
  label,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-[8px] border border-border bg-card px-3 py-2.5 hover:border-border-hover">
      <Checkbox id={id} checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="min-w-0">
        <span className="block text-[12px] font-medium text-foreground">{label}</span>
        <span className="mt-0.5 block text-[12px] text-muted-foreground">{hint}</span>
      </span>
      {checked ? <ShieldCheck aria-hidden="true" className="ml-auto mt-0.5 size-3.5 shrink-0 text-pill-green-ink" /> : null}
    </label>
  );
}
