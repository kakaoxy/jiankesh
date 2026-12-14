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
import { TransferMaintenanceCard } from "@/components/custom/orders/transfer-maintenance-card";
import { disbursementRequest, toYuan, type ApiOrderDisbursement } from "@/lib/orders/api";
import {
  bankBranchLabel,
  CONFIRM_LABELS,
  CONFIRM_TONES,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  secondaryLoanHint,
  sumWan,
  todayISO,
} from "@/lib/orders/presentation";
import { canPerform, hasPendingReassignment, orderPhase, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { Order } from "@/lib/orders/types";

type FieldErrors = Partial<
  Record<"date" | "amount" | "commercialAmount" | "fundAmount" | "checklist" | "note", string>
>;

/** 026 §10 Q4：收件收据/新产证/产调/抵押证移入「过户资料维护」，客户信息面板只留其他材料。 */
const OTHER_DISBURSED_SLOTS = [{ stage: "disbursed" as const, category: "other" }];

type FormState = {
  date: string;
  amount: string;
  commercialAmount: string;
  fundAmount: string;
  note: string;
  checklist: [boolean, boolean, boolean];
};

const SERVER_FIELDS: Record<string, keyof FieldErrors> = {
  disbursement_date: "date",
  disbursement_amount: "amount",
  disbursement_commercial_amount: "commercialAmount",
  disbursement_fund_amount: "fundAmount",
  disbursement_note: "note",
  amount_consistent: "checklist",
};

/** 首错定位：与表单自上而下的顺序一致（复用签单屏 FIELD_FOCUS 模式）。 */
const FIELD_FOCUS: Record<keyof FieldErrors, string> = {
  date: "disbursement-date",
  commercialAmount: "disbursement-commercial",
  fundAmount: "disbursement-fund",
  amount: "disbursement-amount",
  checklist: "disbursement-checklist",
  note: "disbursement-note",
};

function initialForm(order: Order): FormState {
  const approved = order.approvedAmount ?? order.approval?.amount ?? 0;
  return {
    date: order.disbursement?.date ?? todayISO(),
    amount: String(order.disbursement?.amount ?? approved),
    commercialAmount: order.disbursementCommercialAmount
      ? String(order.disbursementCommercialAmount)
      : order.approvalCommercialAmount
        ? String(order.approvalCommercialAmount)
        : order.commercialAmount
          ? String(order.commercialAmount)
          : "",
    fundAmount: order.disbursementFundAmount
      ? String(order.disbursementFundAmount)
      : order.approvalFundAmount
        ? String(order.approvalFundAmount)
        : order.fundAmount
          ? String(order.fundAmount)
          : "",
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
  const appliedSplit = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  const approvalSplit = resolveSplitAmounts(
    order.loanMethod,
    approved,
    order.approvalCommercialAmount,
    order.approvalFundAmount,
  );
  const appliedCommercial = primaryLoanAmount(order.loanMethod, appliedSplit, order.amount) ?? 0;
  const approvalCommercial = primaryLoanAmount(order.loanMethod, approvalSplit, approved) ?? 0;
  const approvalHint = secondaryLoanHint(approvalSplit, approved);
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
      <div className="rounded-[12px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">尚无审批通过记录</p>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {order.approvalResult === "rejected"
            ? "当前审批结果为未通过；请先重新登记为审批通过，再登记银行放款。"
            : "请先登记贷款合同审批通过结果，再登记银行放款。"}
        </p>
        <Link
          href={order.orderNo ? `/orders/${order.key}/approval` : `/orders/${order.key}/sign-confirm`}
          className="mt-3 inline-flex text-[13px] font-semibold text-primary-text underline"
        >
          {order.orderNo ? "前往登记审批" : "前往签单确认"}
        </Link>
      </div>
    );
  }

  const form = draft && draft.key === order.key ? draft.form : initialForm(order);
  const patch = (next: Partial<FormState>) =>
    setDraft({ key: order.key, form: { ...form, ...next } });

  const isCombo = order.loanMethod === "组合贷";
  const commercialValue = Number(form.commercialAmount) || 0;
  const fundValue = Number(form.fundAmount) || 0;
  const amountValue = isCombo ? sumWan(commercialValue, fundValue) : Number(form.amount) || 0;
  const actualSplit = resolveSplitAmounts(
    order.loanMethod,
    amountValue,
    isCombo ? commercialValue : undefined,
    isCombo ? fundValue : undefined,
  );
  const actualCommercial = primaryLoanAmount(order.loanMethod, actualSplit, amountValue) ?? 0;
  const actualHint = secondaryLoanHint(actualSplit, amountValue);
  const commercialDiff = actualCommercial - approvalCommercial;
  // 差额仅作弱提示，不阻断提交（033 §4.3 F2）。
  const mismatch = amountValue > 0 && amountValue !== approved;

  function focusFirstError(next: FieldErrors) {
    const first = (Object.keys(FIELD_FOCUS) as (keyof FieldErrors)[]).find((key) => next[key]);
    if (!first) return;
    window.setTimeout(() => {
      const element = document.getElementById(FIELD_FOCUS[first]);
      element?.scrollIntoView({ block: "center" });
      element?.focus();
    }, 60);
  }

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!form.date) next.date = "请选择放款日期";
    else if (form.date > todayISO()) next.date = "放款日期不得晚于今天";
    else if (approvalDate && form.date < approvalDate) next.date = "放款日期不得早于审批通过日期";
    if (isCombo) {
      if (commercialValue <= 0) next.commercialAmount = "商贷放款金额必须大于 0";
      if (fundValue <= 0) next.fundAmount = "公积金放款金额必须大于 0";
    } else if (!form.amount || amountValue <= 0) {
      next.amount = "放款金额必须大于 0";
    }
    if (!form.checklist[2]) next.checklist = "请勾选“已核对放款金额”后再提交";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstError(next);
      return false;
    }
    return true;
  }

  async function submit() {
    if (!validate()) return;
    const payload: ApiOrderDisbursement = {
      disbursement_date: form.date,
      disbursement_amount: toYuan(amountValue),
      disbursement_commercial_amount: isCombo ? toYuan(commercialValue) : null,
      disbursement_fund_amount: isCombo ? toYuan(fundValue) : null,
      amount_consistent: true,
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
      if (Object.keys(mapped).length > 0) {
        setErrors(mapped);
        focusFirstError(mapped);
      }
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
            <span className="font-mono text-[13px] text-muted-foreground">{order.orderNo}</span>
          </>
        }
        description={`${order.clientName} · 审批商贷 ${formatWan(approvalCommercial)} 万（${approvalHint}） · 放款条件 ${condition ?? "—"} · 跟单 ${order.owner || "未分配"}`}
        actions={
          <Link
            href={`/orders/${order.key}`}
            className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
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
                  ¥{formatWan(actualCommercial)} 万
                  {actualHint ? `（${actualHint}）` : ""}已于 {order.disbursement?.date ?? form.date} 登记；销售端与财务已同步。
                  业务确认仍为<strong className="font-semibold">{confirmInfo}</strong>
                  {confirm === "pending" ? "，不阻塞放款，但会锁定归档、结算与绩效。" : "。"}
                </>
              }
            >
              <Link
                href={`/sales/orders/${order.key}`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                查看业务确认
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </SuccessBanner>
          ) : null}

          {readonlyNotice ? (
            <div className="rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[12px] leading-[1.55] text-muted-foreground">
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
                  groups={[{ title: "放款资料", slots: OTHER_DISBURSED_SLOTS }]}
                  canUpload={canPerform(order, "upload_attachment")}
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
                          setErrors((current) => ({
                            ...current,
                            commercialAmount: undefined,
                            note: undefined,
                          }));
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
                          setErrors((current) => ({
                            ...current,
                            fundAmount: undefined,
                            note: undefined,
                          }));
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
                        setErrors((current) => ({ ...current, amount: undefined, note: undefined }));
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
                    setErrors((current) => ({ ...current, note: undefined }));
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
                onClick={submit}
                disabled={locked || submitting || (!disbursed && !form.checklist[2])}
              >
                {submitting ? "提交中…" : disbursed ? "已登记" : "提交放款登记"}
              </ActionButton>
            </div>
          </div>

          <TransferMaintenanceCard order={order} onRefresh={refresh} />
        </div>

        <aside className="flex min-w-0 flex-col gap-3.5">
          <RailCard title="订单摘要">
            <div className="space-y-0">
              <KV label="订单编号">
                <span className="font-mono">{order.orderNo}</span>
              </KV>
              <KV label="主贷人">{order.clientName}{order.loanCount ? ` · ${order.loanCount}` : ""}</KV>
              <KV label="物业地址">{order.propertyAddress || "—"}</KV>
              <KV label="签单机构">{bankBranchLabel(order.bankShort, order.branch) || "未登记"}</KV>
              <KV label="申请 / 审批商贷">
                {formatWan(appliedCommercial)} / {formatWan(approvalCommercial)} 万
              </KV>
              <KV label="放款条件">{condition ?? "—"}</KV>
              <KV label="财务订单">
                <span className="font-mono">{financeNo}</span>
              </KV>
              <KV label="放款状态">
                {disbursed ? (
                  <span className="text-pill-green-ink">已登记 · {order.disbursement?.date ?? "—"}</span>
                ) : (
                  <span className="text-pill-amber-ink">{pendingReassignment ? "改派审批中" : "未登记"}</span>
                )}
              </KV>
            </div>
          </RailCard>

          <OrderAttachmentsRail order={order} />

          <RailCard title="业务确认待复核">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[12px] font-medium text-foreground">复核人 {order.sales}</p>
                <p className="mt-0.5 text-[12px] text-muted-foreground">实际审批商贷 {formatWan(approvalCommercial)} 万 · 成本 {formatWan(order.costAmount ?? 0)} 元</p>
              </div>
              <Pill tone={CONFIRM_TONES[confirm]}>{confirmInfo}</Pill>
            </div>
            <p className="mt-2 text-[12px] leading-[1.55] text-muted-foreground">
              {confirm === "confirmed"
                ? "销售已确认，归档、结算与绩效已解锁。"
                : "未确认不阻塞放款，但会锁定归档、结算与绩效；可提醒销售复核。"}
            </p>
          </RailCard>

          <RailCard title="提交后影响">
            <ol className="space-y-2.5 text-[12px] leading-[1.5] text-muted-foreground">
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
                放款金额以银行回单为准，可与审批金额不一致；差额请在备注中说明并留存凭证。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                归档与结算仍取决于销售业务确认结果。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                过户资料 · 选填维护，独立保存，不参与放款校验。
              </li>
            </ol>
          </RailCard>

          <RailCard title="登记口径">
            <ul className="space-y-1.5 text-[12px] leading-[1.5] text-muted-foreground">
              <li>· 放款日期不得晚于今天，不得早于审批通过日期。</li>
              <li>· 金额以银行回单为准，精确到元，页面以万元展示；与审批金额不一致不阻断登记。</li>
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
