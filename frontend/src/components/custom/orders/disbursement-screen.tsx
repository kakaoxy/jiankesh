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
import { TransferMaintenanceCard } from "@/components/custom/orders/transfer-maintenance-card";
import { disbursementRequest, toYuan, type ApiOrderDisbursement } from "@/lib/orders/api";
import {
  CONFIRM_LABELS,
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
import {
  FIELD_FOCUS,
  SERVER_FIELDS,
  initialForm,
  type FieldErrors,
  type FormState,
} from "@/components/custom/orders/disbursement-parts";
import { DisbursementFormPanels } from "@/components/custom/orders/disbursement-form-panels";
import { DisbursementAside } from "@/components/custom/orders/disbursement-aside";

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

  function clearErrors(keys: (keyof FieldErrors)[]) {
    setErrors((current) => {
      const next = { ...current };
      for (const key of keys) next[key] = undefined;
      return next;
    });
  }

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

          <DisbursementFormPanels
            order={order}
            form={form}
            errors={errors}
            patch={patch}
            clearErrors={clearErrors}
            isCombo={isCombo}
            locked={locked}
            disbursed={disbursed}
            pendingReassignment={pendingReassignment}
            approvalSplit={approvalSplit}
            approved={approved}
            approvalCommercial={approvalCommercial}
            actualCommercial={actualCommercial}
            actualHint={actualHint}
            commercialDiff={commercialDiff}
            mismatch={mismatch}
            amountValue={amountValue}
            approvalDate={approvalDate}
            condition={condition}
            canUpload={canPerform(order, "upload_attachment")}
            refresh={refresh}
            submitting={submitting}
            submit={submit}
          />

          <TransferMaintenanceCard order={order} onRefresh={refresh} />
        </div>

        <DisbursementAside
          order={order}
          approvalCommercial={approvalCommercial}
          appliedCommercial={appliedCommercial}
          condition={condition}
          financeNo={financeNo}
          disbursed={disbursed}
          pendingReassignment={pendingReassignment}
        />
      </div>
    </div>
  );
}
