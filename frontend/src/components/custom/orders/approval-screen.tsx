"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Calculator, CheckCircle2, CircleAlert } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  OrderLoadState,
  InfoGrid,
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  SectionTitle,
  SuccessBanner,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { OrderAttachmentSlots } from "@/components/custom/orders/order-attachment-slots";
import { APPROVAL_CONDITIONS } from "@/lib/orders/options";
import { approvalRequest, toYuan, type ApiOrderApproval } from "@/lib/orders/api";
import {
  bankName,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  secondaryLoanHint,
  todayISO,
} from "@/lib/orders/presentation";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import { ApprovalRail } from "@/components/custom/orders/approval-rail";
import { canPerform, orderPhase, phaseHint, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import type { ApprovalCondition, Order } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

type FieldErrors = Partial<
  Record<"date" | "bank" | "amount" | "commercialAmount" | "fundAmount", string>
>;

/** 校验失败字段 → 控件 id；对象键顺序即首错定位顺序（与 validate 检查顺序一致）。 */
const FIELD_FOCUS: Record<keyof FieldErrors, string> = {
  date: "approval-date",
  bank: "approval-bank",
  commercialAmount: "approval-commercial",
  fundAmount: "approval-fund",
  amount: "approval-amount",
};

const APPROVAL_SLOTS = ATTACHMENT_CATEGORIES.approval.map((category) => ({
  stage: "approval" as const,
  category,
}));

type FormState = {
  passed: boolean;
  date: string;
  bank: string;
  amount: string;
  commercialAmount: string;
  fundAmount: string;
  condition: ApprovalCondition;
  note: string;
};

/** 后端 422 的字段名 → 表单字段。未映射的错误统一在顶部展示 message。 */
const SERVER_FIELDS: Record<string, keyof FieldErrors> = {
  approval_date: "date",
  approval_amount: "amount",
  approval_commercial_amount: "commercialAmount",
  approval_fund_amount: "fundAmount",
  approval_bank_name: "bank",
  approval_bank_branch_id: "bank",
};

function initialForm(order: Order): FormState {
  return {
    passed: order.approvalResult !== "rejected",
    date: order.approval?.date ?? "",
    bank:
      order.approval?.bank ||
      order.bankFull ||
      `${bankName(order.bankShort)}${order.branch ?? ""}`,
    amount: String(order.approvedAmount ?? order.approval?.amount ?? order.amount),
    commercialAmount: order.approvalCommercialAmount
      ? String(order.approvalCommercialAmount)
      : order.commercialAmount
        ? String(order.commercialAmount)
        : "",
    fundAmount: order.approvalFundAmount
      ? String(order.approvalFundAmount)
      : order.fundAmount
        ? String(order.fundAmount)
        : "",
    condition: order.approval?.condition ?? "收件收据放款",
    note: order.approval?.note ?? "",
  };
}

export function ApprovalScreen({ orderKey }: { orderKey: string }) {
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

  const form = draft && draft.key === order.key ? draft.form : initialForm(order);
  const patch = (next: Partial<FormState>) =>
    setDraft({ key: order.key, form: { ...form, ...next } });

  const phase = orderPhase(order);
  const registered = order.approvalResult === "approved";
  const rejectedBefore = order.approvalResult === "rejected";
  const canRegister = canPerform(order, "register_approval") && !registered;
  const isCombo = order.loanMethod === "组合贷";
  const commercialValue = Number(form.commercialAmount) || 0;
  const fundValue = Number(form.fundAmount) || 0;
  const amountValue = form.passed ? (isCombo ? commercialValue + fundValue : Number(form.amount)) : 0;
  const appliedSplit = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  const appliedCommercial = primaryLoanAmount(order.loanMethod, appliedSplit, order.amount) ?? 0;
  const approvalSplitForm = resolveSplitAmounts(
    order.loanMethod,
    amountValue,
    isCombo ? commercialValue : undefined,
    isCombo ? fundValue : undefined,
  );
  const approvalCommercial = form.passed
    ? (primaryLoanAmount(order.loanMethod, approvalSplitForm, amountValue) ?? 0)
    : 0;
  const appliedHint = secondaryLoanHint(appliedSplit, order.amount);
  const approvalHint = secondaryLoanHint(approvalSplitForm, amountValue);
  const diff = approvalCommercial - appliedCommercial;
  const diffPercent = appliedCommercial > 0 ? (diff / appliedCommercial) * 100 : 0;
  const quickBase = order.loanMethod === "公积金" ? order.amount : appliedCommercial;
  const quickAmounts = [quickBase - 80, quickBase - 30, quickBase].filter(
    (amount) => amount > 0,
  );

  const orderId = order.id;
  const orderBankShort = order.bankShort;
  const orderSignDate = order.signDate;
  const contractAmount = order.contractAmount;
  const salesName = order.sales;
  const bankDefault = order.bankFull ?? "";

  function focusField(key: keyof FieldErrors) {
    // 组合贷的审批总额没有独立输入框，聚焦到第一笔商贷金额输入框（合计行紧邻其下）。
    const id = key === "amount" && isCombo ? "approval-commercial" : FIELD_FOCUS[key];
    window.setTimeout(() => {
      const element = document.getElementById(id);
      if (!element) return;
      element.scrollIntoView({ block: "center", behavior: "smooth" });
      element.focus({ preventScroll: true });
    }, 60);
  }

  function focusFirstError(next: FieldErrors) {
    const first = (Object.keys(FIELD_FOCUS) as (keyof FieldErrors)[]).find((key) => next[key]);
    if (first) focusField(first);
  }

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!form.date) next.date = "请选择审批通过日期";
    else if (form.date > todayISO()) next.date = "审批日期不得晚于今天";
    else if (orderSignDate && form.date < orderSignDate) next.date = "审批日期不得早于签单日期";
    if (form.passed && !form.bank) next.bank = "请填写再次确认银行";
    if (form.passed && isCombo) {
      if (commercialValue <= 0) next.commercialAmount = "商贷审批金额必须大于 0";
      if (fundValue <= 0) next.fundAmount = "公积金审批金额必须大于 0";
    } else {
      if (form.passed && (!form.amount || Number(form.amount) <= 0)) next.amount = "审批通过时金额必须大于 0";
    }
    // 与后端 42241 同口径：合同价 >0 时才比较；组合贷总额与纯贷金额都挂 amount（对应 approval_amount）。
    if (form.passed && contractAmount > 0 && amountValue > contractAmount) {
      next.amount = "审批金额不能大于合同价";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstError(next);
      return false;
    }
    return true;
  }

  async function submit() {
    if (!validate()) return;
    const payload: ApiOrderApproval = {
      approval_date: form.date,
      approval_result: form.passed ? "approved" : "rejected",
      approval_bank_name: form.passed ? form.bank : null,
      approval_bank_short: form.passed ? (orderBankShort ?? form.bank) : null,
      approval_amount: form.passed ? toYuan(amountValue) : null,
      approval_commercial_amount: form.passed && isCombo ? toYuan(commercialValue) : null,
      approval_fund_amount: form.passed && isCombo ? toYuan(fundValue) : null,
      disbursement_condition: form.passed ? form.condition : null,
      approval_note: form.note || null,
    };
    const result = await run(() =>
      orderId ? approvalRequest(orderId, payload) : Promise.reject(new Error("订单缺少内部编号，请刷新后重试。")),
    );
    if (result.ok) {
      await refresh();
      toast({
        title: form.passed ? "审批通过已登记" : "审批未通过已登记",
        description: form.passed
          ? `订单状态更新为贷款合同审批通过，请 ${salesName} 复核业务确认。`
          : "订单保留，实际审批金额按 0 登记，可继续补充材料或走取消流程。",
      });
      return;
    }
    if (result.reason === "busy") return;
    const fieldErrors = result.fieldErrors;
    if (fieldErrors) {
      const mapped: FieldErrors = {};
      for (const [field, message] of Object.entries(fieldErrors)) {
        const local = SERVER_FIELDS[field];
        if (local) mapped[local] = message;
      }
      setErrors(mapped);
      if (Object.keys(mapped).length > 0) focusFirstError(mapped);
    }
  }

  let readonlyNotice: string | null = null;
  if (registered) readonlyNotice = "审批通过结果已登记；如需更正，请由有权限的跟单在新流程中处理。";
  else if (!canRegister) readonlyNotice = `当前订单处于「${phaseLabel(order)}」，审批结果不可再登记。`;

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="APPROVAL · 登记审批"
        title={rejectedBefore && canRegister ? "重新登记审批结果" : "登记审批通过"}
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            <span className="font-mono text-[13px] text-muted-foreground">{order.orderNo}</span>
          </>
        }
        description={`${order.clientName} · ${order.bankFull || order.bankShort || "银行未登记"} · 跟单 ${order.owner || "未分配"} · 签单 ${order.signDate ?? "未登记"} · ${phaseHint(order)}`}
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
          {
            label: "贷款合同审批",
            hint: registered
              ? "已通过 · 待业务确认"
              : rejectedBefore
                ? "已驳回 · 待重新登记"
                : "登记中",
            state: registered ? "done" : "on",
          },
          {
            label: "放款",
            hint: phase === "disbursed" || phase === "done" ? "已放款" : registered ? "待登记" : "待审批",
            state: phase === "disbursed" || phase === "done" ? "done" : registered ? "on" : "todo",
          },
          { label: "完结归档", hint: phase === "done" ? "已归档" : "待处理", state: phase === "done" ? "done" : "todo" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {registered ? (
            <SuccessBanner
              title="审批通过已登记 · 等待报单人复核"
              description={
                <>
                  状态已更新为<strong className="font-semibold">贷款合同审批通过</strong>；请 {order.sales} 复核业务确认。
                  业务确认不阻塞放款，但会阻塞归档、结算与绩效。
                </>
              }
            >
              {canPerform(order, "disburse") ? (
                <Link
                  href={`/orders/${order.key}/disbursement`}
                  className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                >
                  去登记放款
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              ) : null}
            </SuccessBanner>
          ) : rejectedBefore && canRegister ? (
            <SuccessBanner
              title="审批未通过已登记"
              description="订单保留、实际审批金额按 0 登记。补充材料后可在这里重新登记为审批通过。"
            />
          ) : null}

          {readonlyNotice ? (
            <div className="rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[12px] leading-[1.55] text-muted-foreground">
              {readonlyNotice}
            </div>
          ) : null}

          {submitError ? <WarningBanner>{submitError}</WarningBanner> : null}

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={1} title="签单机构" hint="签单时锁定 · 审批材料可在此上传" />
              <InfoGrid
                columns={3}
                items={[
                  { label: "签单银行", value: bankDefault || "未登记" },
                  { label: "支行", value: order.branch || "—" },
                  { label: "信贷员", value: order.officer || "未分配" },
                ]}
              />
              <div className="border-t border-divider-users pt-4">
                <OrderAttachmentSlots
                  orderId={order.id}
                  attachments={order.attachments}
                  groups={[{ title: "审批资料", slots: APPROVAL_SLOTS }]}
                  canUpload={canPerform(order, "upload_attachment")}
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
                    setErrors({});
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
                    setErrors({});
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
                      setErrors((current) => ({ ...current, date: undefined }));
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
                      setErrors((current) => ({ ...current, bank: undefined }));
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
                            setErrors((current) => ({
                              ...current,
                              commercialAmount: undefined,
                              amount: undefined,
                            }));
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
                            setErrors((current) => ({
                              ...current,
                              fundAmount: undefined,
                              amount: undefined,
                            }));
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
                          setErrors((current) => ({ ...current, amount: undefined }));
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
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="放款条件">
                {APPROVAL_CONDITIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-checked={form.condition === item}
                    disabled={!canRegister}
                    onClick={() => patch({ condition: item })}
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
              <ActionButton onClick={submit} disabled={!canRegister || submitting}>
                {submitting ? "提交中…" : registered ? "已登记" : rejectedBefore ? "重新登记审批结果" : "提交审批结果"}
              </ActionButton>
            </div>
          </div>
        </div>
        <ApprovalRail order={order} defaultBank={bankDefault} />
      </div>
    </div>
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
