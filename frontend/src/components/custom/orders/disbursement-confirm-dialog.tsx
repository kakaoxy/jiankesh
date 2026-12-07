"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Checkbox, Field, Input } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import { disbursementRequest, toYuan, type ApiOrderDisbursement } from "@/lib/orders/api";
import { useSubmission } from "@/lib/orders/use-submission";
import { formatWan, todayISO } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";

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
  const { submitting, run } = useSubmission();
  const approved = order ? (order.approvedAmount ?? order.approval?.amount ?? 0) : 0;
  const approvalDate = order?.approval?.date ?? "";
  const invalidDate = !date || date > todayISO() || Boolean(approvalDate && date < approvalDate);

  async function submit() {
    if (!order || !order.id || submitting) return;
    const orderId = order.id;
    if (invalidDate) {
      toast({ title: "放款日期不正确", description: "不得晚于今天，也不得早于审批通过日期。", variant: "error" });
      return;
    }
    if (approved <= 0) {
      toast({ title: "缺少批复金额", description: "请先在登记审批中补充批复金额。", variant: "error" });
      return;
    }
    if (!checked) return;
    const payload: ApiOrderDisbursement = {
      disbursement_date: date,
      disbursement_amount: toYuan(approved),
      disbursement_note: null,
    };
    const result = await run(() => disbursementRequest(orderId, payload));
    if (!result.ok) {
      if (result.reason === "busy") return;
      toast({
        title: "放款登记失败",
        description: result.fieldErrors ? Object.values(result.fieldErrors)[0] : result.message,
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
          <ActionButton onClick={() => void submit()} disabled={submitting || !checked || invalidDate || approved <= 0}>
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
              <span className="text-muted-foreground">批复金额</span>
              <span className="font-semibold text-foreground">{formatWan(approved)} 万</span>
            </p>
          </div>
          <Field label="放款日期" htmlFor="list-disbursement-date" required>
            <Input
              id="list-disbursement-date"
              type="date"
              value={date}
              max={todayISO()}
              min={approvalDate || undefined}
              onChange={(event) => setDate(event.target.value)}
              aria-invalid={invalidDate}
            />
          </Field>
          <label className="flex items-start gap-2 rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[11px] leading-[1.55] text-foreground">
            <Checkbox
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
              className="mt-0.5"
            />
            <span>已核对银行回单，放款金额与批复金额一致</span>
          </label>
        </div>
      ) : null}
    </OverlayPanel>
  );
}
