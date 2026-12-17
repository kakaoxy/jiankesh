"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";

import { useToast } from "@/components/custom/toast";
import {
  OrderLoadState,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  SuccessBanner,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { approvalRequest, toYuan, type ApiOrderApproval } from "@/lib/orders/api";
import {
  primaryLoanAmount,
  resolveSplitAmounts,
  secondaryLoanHint,
  todayISO,
} from "@/lib/orders/presentation";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import { ApprovalRail } from "@/components/custom/orders/approval-rail";
import { canPerform, orderPhase, phaseHint, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import {
  FIELD_FOCUS,
  SERVER_FIELDS,
  initialForm,
  type FieldErrors,
  type FormState,
} from "@/components/custom/orders/approval-form";
import { ApprovalFormPanels } from "@/components/custom/orders/approval-form-panels";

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

  function clearErrors(keys: (keyof FieldErrors)[]) {
    if (keys.length === 0) return;
    setErrors((current) => {
      const next = { ...current };
      for (const key of keys) next[key] = undefined;
      return next;
    });
  }

  function resetErrors() {
    setErrors({});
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

          <ApprovalFormPanels
            order={order}
            form={form}
            errors={errors}
            patch={patch}
            clearErrors={clearErrors}
            resetErrors={resetErrors}
            canRegister={canRegister}
            canUpload={canPerform(order, "upload_attachment")}
            isCombo={isCombo}
            amountValue={amountValue}
            appliedCommercial={appliedCommercial}
            approvalCommercial={approvalCommercial}
            appliedHint={appliedHint}
            approvalHint={approvalHint}
            diff={diff}
            diffPercent={diffPercent}
            quickAmounts={quickAmounts}
            submitting={submitting}
            registered={registered}
            rejectedBefore={rejectedBefore}
            refresh={refresh}
            submit={submit}
          />
        </div>
        <ApprovalRail order={order} defaultBank={bankDefault} />
      </div>
    </div>
  );
}
