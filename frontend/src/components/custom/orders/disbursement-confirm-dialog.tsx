"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Checkbox, Field, Input } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import { disbursementRequest, toYuan, type ApiOrderDisbursement } from "@/lib/orders/api";
import { useSubmission } from "@/lib/orders/use-submission";
import { formatWan, resolveSplitAmounts, sumWan, todayISO } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";

type DialogFieldErrors = Partial<Record<"date" | "amount" | "commercialAmount" | "fundAmount", string>>;

const SERVER_FIELDS: Record<string, keyof DialogFieldErrors> = {
  disbursement_date: "date",
  disbursement_amount: "amount",
  disbursement_commercial_amount: "commercialAmount",
  disbursement_fund_amount: "fundAmount",
};

/** 首错定位：与弹窗表单自上而下的顺序一致（复用签单屏 FIELD_FOCUS 模式）。 */
const FIELD_FOCUS: Record<keyof DialogFieldErrors, string> = {
  commercialAmount: "list-commercial",
  fundAmount: "list-fund",
  amount: "list-amount",
  date: "list-disbursement-date",
};

export function DisbursementConfirmDialog({
  order,
  open,
  onOpenChange,
  onDone,
}: {
  order: Order | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [date, setDate] = useState(todayISO());
  const [checked, setChecked] = useState(false);
  const [amount, setAmount] = useState(
    order ? String(order.approvedAmount ?? order.approval?.amount ?? 0) : "",
  );
  const [commercial, setCommercial] = useState(
    order?.approvalCommercialAmount ? String(order.approvalCommercialAmount) : "",
  );
  const [fund, setFund] = useState(
    order?.approvalFundAmount ? String(order.approvalFundAmount) : "",
  );
  const [errors, setErrors] = useState<DialogFieldErrors>({});
  const { submitting, run } = useSubmission();
  const approved = order ? (order.approvedAmount ?? order.approval?.amount ?? 0) : 0;
  const approvalSplit = order
    ? resolveSplitAmounts(
        order.loanMethod,
        approved,
        order.approvalCommercialAmount,
        order.approvalFundAmount,
      )
    : {};
  const approvalDate = order?.approval?.date ?? "";
  const invalidDate = !date || date > todayISO() || Boolean(approvalDate && date < approvalDate);
  const isCombo = order?.loanMethod === "组合贷";
  const commercialValue = Number(commercial) || 0;
  const fundValue = Number(fund) || 0;
  const amountValue = isCombo ? sumWan(commercialValue, fundValue) : Number(amount) || 0;
  const amountValid = isCombo ? commercialValue > 0 && fundValue > 0 : amountValue > 0;
  // 差额仅作弱提示，不阻断提交（033 §4.3 F2）。
  const mismatch = Boolean(order) && amountValue > 0 && amountValue !== approved;

  function focusFirstError(next: DialogFieldErrors) {
    const first = (Object.keys(FIELD_FOCUS) as (keyof DialogFieldErrors)[]).find((key) => next[key]);
    if (!first) return;
    window.setTimeout(() => {
      const element = document.getElementById(FIELD_FOCUS[first]);
      element?.scrollIntoView({ block: "center" });
      element?.focus();
    }, 60);
  }

  function validate(): boolean {
    const next: DialogFieldErrors = {};
    if (!date) next.date = "请选择放款日期";
    else if (date > todayISO()) next.date = "放款日期不得晚于今天";
    else if (approvalDate && date < approvalDate) next.date = "放款日期不得早于审批通过日期";
    if (isCombo) {
      if (commercialValue <= 0) next.commercialAmount = "商贷放款金额必须大于 0";
      if (fundValue <= 0) next.fundAmount = "公积金放款金额必须大于 0";
    } else if (amountValue <= 0) {
      next.amount = "放款金额必须大于 0";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstError(next);
      return false;
    }
    return true;
  }

  async function submit() {
    if (!order || !order.id || submitting) return;
    const orderId = order.id;
    if (!validate()) return;
    if (approved <= 0) {
      toast({ title: "缺少批复金额", description: "请先在登记审批中补充批复金额。", variant: "error" });
      return;
    }
    if (!checked) return;
    const payload: ApiOrderDisbursement = {
      disbursement_date: date,
      disbursement_amount: toYuan(amountValue),
      disbursement_commercial_amount: isCombo ? toYuan(commercialValue) : null,
      disbursement_fund_amount: isCombo ? toYuan(fundValue) : null,
      amount_consistent: true,
      disbursement_note: null,
    };
    const result = await run(() => disbursementRequest(orderId, payload));
    if (!result.ok) {
      if (result.reason === "busy") return;
      let message = result.message;
      if (result.fieldErrors) {
        const mapped: DialogFieldErrors = {};
        for (const [field, text] of Object.entries(result.fieldErrors)) {
          const local = SERVER_FIELDS[field];
          if (local) mapped[local] = text;
        }
        if (Object.keys(mapped).length > 0) {
          setErrors(mapped);
          focusFirstError(mapped);
          message = Object.values(mapped)[0] ?? message;
        } else {
          message = Object.values(result.fieldErrors)[0] ?? message;
        }
      }
      toast({
        title: "放款登记失败",
        description: message,
        variant: "error",
      });
      return;
    }
    onOpenChange(false);
    onDone();
    toast({ title: "放款已登记", description: `${order.orderNo ?? order.key} 已进入已放款状态。` });
  }

  return (
    <OverlayPanel
      open={open}
      onOpenChange={onOpenChange}
      title="确认登记放款？"
      submitting={submitting}
      icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
      footer={
        <>
          <ActionButton variant="secondary" onClick={() => onOpenChange(false)} disabled={submitting}>
            返回
          </ActionButton>
          <ActionButton
            onClick={() => void submit()}
            disabled={submitting || !checked || invalidDate || !amountValid}
          >
            {submitting ? "提交中…" : "确认放款"}
          </ActionButton>
        </>
      }
    >
      {order ? (
        <div className="space-y-4 text-[12px]">
          <div className="space-y-2">
            <p className="flex items-center justify-between gap-4 border-b border-divider-users pb-2 text-[11px]">
              <span className="text-muted-foreground">订单</span>
              <span className="font-medium text-foreground">{order.orderNo ?? order.key}</span>
            </p>
            <p className="flex items-center justify-between gap-4 border-b border-divider-users pb-2 text-[11px]">
              <span className="text-muted-foreground">客户 / 机构</span>
              <span className="text-right font-medium text-foreground">
                {order.clientName} · {order.bankShort ?? "—"}
                {order.branch ? ` ${order.branch}` : ""}
              </span>
            </p>
            <p className="flex items-center justify-between gap-4 border-b border-divider-users pb-2 text-[11px]">
              <span className="text-muted-foreground">审批商贷</span>
              <span className="font-semibold text-foreground">
                {approvalSplit.commercial === undefined
                  ? "—"
                  : `${formatWan(approvalSplit.commercial)} 万`}
              </span>
            </p>
            <p className="flex items-center justify-between gap-4 border-b border-divider-users pb-2 text-[11px]">
              <span className="text-muted-foreground">审批公积金</span>
              <span className="font-medium text-muted-foreground">
                {approvalSplit.fund === undefined ? "—" : `${formatWan(approvalSplit.fund)} 万`}
              </span>
            </p>
            <p className="flex items-center justify-between gap-4 border-b border-divider-users pb-2 text-[11px]">
              <span className="text-muted-foreground">审批总额</span>
              <span className="font-medium text-muted-foreground">{formatWan(approved)} 万</span>
            </p>
          </div>
          {isCombo ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="商贷放款金额（万元）" htmlFor="list-commercial" required error={errors.commercialAmount}>
                <Input
                  id="list-commercial"
                  type="number"
                  min={0}
                  step={1}
                  value={commercial}
                  placeholder={order.approvalCommercialAmount ? String(order.approvalCommercialAmount) : "0"}
                  onChange={(event) => {
                    setCommercial(event.target.value);
                    setErrors((current) => ({ ...current, commercialAmount: undefined }));
                  }}
                  aria-invalid={Boolean(errors.commercialAmount) || commercialValue <= 0}
                />
              </Field>
              <Field label="公积金放款金额（万元）" htmlFor="list-fund" required error={errors.fundAmount}>
                <Input
                  id="list-fund"
                  type="number"
                  min={0}
                  step={1}
                  value={fund}
                  placeholder={order.approvalFundAmount ? String(order.approvalFundAmount) : "0"}
                  onChange={(event) => {
                    setFund(event.target.value);
                    setErrors((current) => ({ ...current, fundAmount: undefined }));
                  }}
                  aria-invalid={Boolean(errors.fundAmount) || fundValue <= 0}
                />
              </Field>
              <p className="text-[10px] text-muted-foreground sm:col-span-2">
                合计 {formatWan(amountValue)} 万，审批金额 {formatWan(approved)} 万；不一致不阻断登记
              </p>
            </div>
          ) : (
            <Field label="放款金额（万元）" htmlFor="list-amount" required error={errors.amount}>
              <Input
                id="list-amount"
                type="number"
                min={0}
                step={1}
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  setErrors((current) => ({ ...current, amount: undefined }));
                }}
                aria-invalid={Boolean(errors.amount) || amountValue <= 0}
              />
            </Field>
          )}
          {mismatch ? (
            <div className="flex items-start gap-2 rounded-[7px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2 text-[10px] leading-[1.55] text-[#8a5300]">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              放款金额与审批金额不一致（差额 {formatWan(amountValue - approved)} 万），将按实际放款金额登记；请核对银行回单后确认。
            </div>
          ) : null}
          <Field label="放款日期" htmlFor="list-disbursement-date" required error={errors.date}>
            <Input
              id="list-disbursement-date"
              type="date"
              value={date}
              max={todayISO()}
              min={approvalDate || undefined}
              onChange={(event) => {
                setDate(event.target.value);
                setErrors((current) => ({ ...current, date: undefined }));
              }}
              aria-invalid={Boolean(errors.date) || invalidDate}
            />
          </Field>
          <label className="flex items-start gap-2 rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[11px] leading-[1.55] text-foreground">
            <Checkbox
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
              className="mt-0.5"
            />
            <span>已核对放款金额与银行回单</span>
          </label>
        </div>
      ) : null}
    </OverlayPanel>
  );
}
