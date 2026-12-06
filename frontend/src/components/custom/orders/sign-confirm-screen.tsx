"use client";

import { useState } from "react";
import Link from "next/link";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
  OrderLoadState,
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  SectionTitle,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { bankBranchLabel, calculateRebate, formatMoney, todayISO } from "@/lib/orders/presentation";
import { MISSING_CLIENT_NAME, signConfirmRequest, toYuan, type ApiOrderSignConfirm } from "@/lib/orders/api";
import { canPerform, orderPhase, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import { SignConfirmAside, SignConfirmDialog } from "@/components/custom/orders/sign-confirm-aside";
import { SupervisionField } from "@/components/custom/orders/supervision-field";
import { SignSuccess } from "@/components/custom/orders/sign-success";
import {
  CustomerInfoPanel,
  SERVER_FIELDS,
  SignInfoPanel,
  initialForm,
  type FieldErrors,
  type FormState,
} from "@/components/custom/orders/sign-confirm-panels";
import { cn } from "@/lib/utils";

export function SignConfirmScreen({ orderKey }: { orderKey: string }) {
  const { status, order, error, refresh } = useOrderDetail(orderKey);
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();
  const [draft, setDraft] = useState<{ key: string; form: FormState } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirmOpen, setConfirmOpen] = useState(false);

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
  const clearError = (key: keyof FieldErrors) =>
    setErrors((current) => ({ ...current, [key]: undefined }));

  const phase = orderPhase(order);
  const signed = Boolean(order.orderNo) && phase !== "sign" && phase !== "cancelled";
  const canSign = canPerform(order, "sign");
  const orderNo = order.orderNo ?? "提交后生成";
  const financeNo = order.financeOrderNo ?? "签单后生成";
  const policy = order.salesPolicy ?? "待补充";
  const rebate =
    order.salesPolicyDetail?.amount ?? calculateRebate(order.amount, order.salesPolicy);
  const costValue = form.costIncurred ? Number(form.costAmount) || 0 : 0;
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  const orderId = order.id;
  const orderAmount = order.amount;
  const bankBranchId = order.bankBranchId ?? null;
  const officerId = order.officerId ?? null;
  const salesPolicy = order.salesPolicy ?? null;

  if (phase === "cancelled") {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">订单已取消</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {order.cancelReason ? `取消原因：${order.cancelReason}` : "该订单已取消，不能再进行签单确认。"}
        </p>
        <Link href="/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回订单名册
        </Link>
      </div>
    );
  }

  if (signed) {
    return (
      <SignSuccess
        order={order}
        orderNo={order.orderNo ?? orderNo}
        financeNo={financeNo}
        signDate={order.signDate ?? form.signDate}
        signTime={order.signTime ?? form.signTime}
        costIncurred={order.costIncurred ?? form.costIncurred}
        costValue={order.costAmount ?? costValue}
        address={order.address ?? form.address}
        supervision={order.supervision ?? form.supervision}
        agency={order.agency ?? form.agency}
        otherAgency={form.otherAgency}
        nextHref={canPerform(order, "register_approval") ? `/orders/${order.key}/approval` : `/orders/${order.key}`}
        nextLabel={canPerform(order, "register_approval") ? "下一步：登记审批" : "查看订单详情"}
      />
    );
  }

  if (phase !== "sign" || !canSign) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">尚未进入签单确认</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          当前订单处于「{phaseLabel(order)}」，请先完成派单或前往订单详情查看进度。
        </p>
        <Link
          href={`/orders/${order.key}`}
          className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline"
        >
          查看订单详情
        </Link>
      </div>
    );
  }

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!form.signDate) next.date = "请选择签单日期";
    else if (form.signDate > todayISO()) next.date = "签单日期不得晚于今天";
    if (!form.signTime) next.time = "请选择签单时间";
    if (!form.address.trim()) next.address = "请填写签单地址";
    const name = form.clientName.trim();
    if (!name) next.clientName = "请填写主贷人姓名";
    else if (name.length < 2) next.clientName = "姓名至少 2 个字";
    else if (name.length > 50) next.clientName = "姓名不超过 50 个字";
    if (form.costIncurred && costValue <= 0) next.cost = "有支出时成本金额必须大于 0";
    if (needsAgency && !form.agency) next.agency = "请选择监管机构";
    if (needsAgency && form.agency === "其他机构" && !form.otherAgency.trim()) next.agency = "请填写监管机构名称";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      const focusId = next.date
        ? "sign-date"
        : next.time
          ? "sign-time"
          : next.address
            ? "sign-address"
            : next.clientName
              ? "sign-client"
              : next.cost
                ? "sign-cost"
                : form.agency === "其他机构"
                  ? "sign-agency-name"
                  : "sign-agency";
      window.setTimeout(() => document.getElementById(focusId)?.focus(), 0);
      return false;
    }
    return true;
  }

  const orderLoanMethod = order.loanMethod;
  const orderLoanCount = order.loanCount;

  function openConfirm() {
    if (!orderLoanMethod || !orderLoanCount) {
      toast({ title: "订单缺少贷款方式或套数", description: "请先在订单详情补充后再签单。", variant: "error" });
      return;
    }
    if (validate()) setConfirmOpen(true);
  }

  async function confirmSign() {
    if (!orderLoanMethod || !orderLoanCount) {
      toast({ title: "订单缺少贷款方式或套数", description: "请先在订单详情补充后再签单。", variant: "error" });
      return;
    }
    const payload: ApiOrderSignConfirm = {
      sign_date: form.signDate,
      sign_time: form.signTime,
      sign_address: form.address.trim(),
      loan_method: orderLoanMethod,
      loan_amount: toYuan(orderAmount),
      loan_count: orderLoanCount,
      customer_name: form.clientName.trim(),
      bank_branch_id: bankBranchId,
      officer_id: officerId,
      sales_policy: salesPolicy,
      supervision: form.supervision,
      supervision_agency: needsAgency ? (form.agency === "其他机构" ? "其他" : (form.agency as "置业担保" | "同策")) : null,
      supervision_agency_name:
        needsAgency && form.agency === "其他机构" ? form.otherAgency.trim() : null,
      has_cost: form.costIncurred,
      cost_amount: form.costIncurred ? String(Math.round(costValue)) : "0",
      cost_note: form.costIncurred ? form.costNote || null : null,
    };
    const result = await run(() =>
      orderId ? signConfirmRequest(orderId, payload) : Promise.reject(new Error("订单缺少内部编号，请刷新后重试。")),
    );
    if (result.ok) {
      setConfirmOpen(false);
      await refresh();
      toast({
        title: `签单确认已提交 · 订单编号 ${result.value.order_no ?? orderNo}`,
        description: "订单已成立，财务订单与政策快照已生成。",
      });
      return;
    }
    if (result.reason === "busy") return;
    setConfirmOpen(false);
    if (result.fieldErrors) {
      const mapped: FieldErrors = {};
      for (const [field, message] of Object.entries(result.fieldErrors)) {
        const local = SERVER_FIELDS[field];
        if (local) mapped[local] = message;
      }
      setErrors(mapped);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="SIGNING · 签单确认"
        title="签单确认"
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            <span className="font-mono text-[11px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
          </>
        }
        description={`${form.clientName || MISSING_CLIENT_NAME} · ${order.store || "门店未登记"} · ${order.bankShort || "银行未登记"}${order.branch ? ` ${order.branch}` : ""} · 预约 ${order.appointmentDate ? `${order.appointmentDate}${order.appointmentTime ? ` ${order.appointmentTime}` : ""}` : "未登记"}`}
        back={{ href: "/orders", label: "返回名册" }}
      />

      <OrderStepper
        steps={[
          { label: "报单", hint: "预约已提交", state: "done" },
          { label: "派单", hint: "机构已分配", state: "done" },
          { label: "签单确认", hint: "待提交", state: "on" },
          { label: "贷款合同审批", hint: "待登记", state: "todo" },
          { label: "放款", hint: "待登记", state: "todo" },
          { label: "完结归档", hint: "待处理", state: "todo" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {submitError ? <WarningBanner>{submitError}</WarningBanner> : null}

          <SignInfoPanel order={order} form={form} errors={errors} patch={patch} clearError={clearError} />

          <CustomerInfoPanel
            order={order}
            clientName={form.clientName}
            error={errors.clientName}
            onClientNameChange={(value) => {
              patch({ clientName: value });
              clearError("clientName");
            }}
          />

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={3} title="签单机构" hint="派单结果 · 已锁定" />
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-border bg-card p-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-[8px] bg-primary-soft text-[9px] font-semibold text-primary-text">
                    {order.bankShort || "—"}
                  </span>
                  <div>
                    <p className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
                      {bankBranchLabel(order.bankShort, order.branch)}
                      <Pill tone="green">已分配</Pill>
                    </p>
                    <p className="mt-0.5 text-[9px] text-muted-foreground">{order.bankFull || "机构信息待补充"}</p>
                  </div>
                </div>
                <Link
                  href={`/orders/${order.key}`}
                  className="inline-flex h-8 items-center rounded-[6px] border border-border-strong px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                >
                  申请改派
                </Link>
              </div>
              <InfoGrid
                columns={3}
                items={[
                  { label: "信贷员", value: order.officer ?? "未分配" },
                  { label: "信贷员电话", value: order.officerPhone ?? "—" },
                  { label: "跟单人", value: order.owner || "未分配" },
                  { label: "接待人", value: order.receiver || "不指定" },
                  { label: "派单时间", value: order.updatedAt },
                ]}
              />
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={4} title="监管信息" hint="监管机构按报单带出，可修改" />
              <SupervisionField
                idPrefix="sign"
                supervision={form.supervision}
                agency={form.agency}
                agencyName={form.otherAgency}
                otherValue="其他机构"
                error={{ agency: errors.agency }}
                required
                onChange={(next) => {
                  patch({
                    ...(next.supervision !== undefined ? { supervision: next.supervision } : {}),
                    ...(next.agency !== undefined ? { agency: next.agency } : {}),
                    ...(next.agencyName !== undefined ? { otherAgency: next.agencyName } : {}),
                  });
                  setErrors((current) => ({ ...current, agency: undefined }));
                }}
                hint="监管机构将写入合同与财务订单；带押过户需同时确认原贷款结清方式。"
                emptyHint="不监管或暂不确定时合同不写入监管机构；财务订单仍保留监管情况字段，归档前需复核。"
              />
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={5} title="政策与成本" hint="销售政策 · 成本归集" />
              <div className="rounded-[8px] bg-secondary px-3.5 py-3">
                <InfoGrid
                  columns={2}
                  items={[
                    { label: "给销售政策", value: policy },
                    {
                      label: "销售政策合计",
                      value: order.salesPolicyDetail
                        ? `${formatMoney(order.salesPolicyDetail.amount)} 元`
                        : "—",
                    },
                    { label: "政策快照", value: order.policySnapshot ?? "签单后生成" },
                  ]}
                />
              </div>
              <p className="text-[9px] leading-[1.6] text-muted-foreground">
                给销售政策在派单时锁定并计算合计，签单确认不再重算；成本单笔计入财务订单「其他成本」，不参与返点计算。两者共同构成销售利益分配口径，政策快照按签单日期锁定。
              </p>
              <div className="inline-flex w-full max-w-[280px] rounded-[7px] bg-[#f7f4f1] p-0.5" role="tablist" aria-label="是否有支出">
                {[
                  { value: true, label: "有支出" },
                  { value: false, label: "无支出" },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="tab"
                    aria-selected={form.costIncurred === item.value}
                    onClick={() => {
                      patch({ costIncurred: item.value });
                      setErrors((current) => ({ ...current, cost: undefined }));
                    }}
                    className={cn(
                      "h-8 flex-1 rounded-[6px] text-[10px]",
                      form.costIncurred === item.value
                        ? "border border-primary-border bg-card font-semibold text-primary-text"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {form.costIncurred ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)]">
                    <Field label="成本金额" htmlFor="sign-cost" required error={errors.cost}>
                      <div className="flex items-stretch">
                        <Input
                          id="sign-cost"
                          type="number"
                          min={0}
                          step={100}
                          value={form.costAmount}
                          onChange={(event) => {
                            patch({ costAmount: event.target.value });
                            setErrors((current) => ({ ...current, cost: undefined }));
                          }}
                          className="rounded-r-none"
                          aria-invalid={Boolean(errors.cost)}
                        />
                        <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-3 text-[11px] text-muted-foreground">
                          元
                        </span>
                      </div>
                    </Field>
                    <div className="flex items-end pb-2 text-[9.5px] leading-[1.5] text-muted-foreground">
                      成本计入“其他成本 · 单笔归集”，审批通过后进入财务订单；金额必须大于 0。
                    </div>
                  </div>
                  <Field label="成本备注" htmlFor="sign-cost-note" description={`最多 120 字 · ${form.costNote.length}/120`}>
                    <Textarea
                      id="sign-cost-note"
                      maxLength={120}
                      rows={2}
                      value={form.costNote}
                      onChange={(event) => patch({ costNote: event.target.value })}
                      placeholder="列明成本构成，便于财务核对"
                    />
                  </Field>
                </>
              ) : (
                <div className="rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[10px] leading-[1.5] text-muted-foreground">
                  选择“无支出”后成本金额记为 0，提交前检查会提示确认；如需补录请在审批前联系跟单主管。
                </div>
              )}
            </div>
          </OrderPanel>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">
              提交后<strong className="font-semibold text-foreground">订单成立</strong>并生成编号与政策快照，签单信息将锁定。
            </p>
            <div className="flex gap-2">
              <ActionButton onClick={openConfirm} disabled={submitting}>
                {submitting ? "提交中…" : "提交并生成编号"}
              </ActionButton>
            </div>
          </div>
        </div>

        <SignConfirmAside
          order={order}
          orderNo={orderNo}
          financeNo={financeNo}
          policy={policy}
          rebate={rebate}
          signDate={form.signDate}
          costIncurred={form.costIncurred}
          costValue={costValue}
          address={form.address}
          supervision={form.supervision}
          agency={needsAgency ? (form.agency === "其他机构" ? form.otherAgency : form.agency) : form.supervision}
        />
      </div>

      <SignConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        order={order}
        orderNo={orderNo}
        signDate={form.signDate}
        signTime={form.signTime}
        clientName={form.clientName}
        costIncurred={form.costIncurred}
        costValue={costValue}
        onConfirm={confirmSign}
        submitting={submitting}
      />
    </div>
  );
}
