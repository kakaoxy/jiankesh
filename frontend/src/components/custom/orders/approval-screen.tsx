"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Calculator, CheckCircle2, CircleAlert } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  SectionTitle,
  SuccessBanner,
} from "@/components/custom/orders/order-ui";
import { APPROVAL_CONDITIONS } from "@/lib/orders/options";
import { bankName, formatWan } from "@/lib/orders/presentation";
import { useOrderStore } from "@/lib/orders/store";
import { ApprovalRail } from "@/components/custom/orders/approval-rail";
import type { ApprovalCondition } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

const REVIEW_BANKS = [
  "中国银行浦东分行",
  "中国银行徐汇支行",
  "中信银行静安支行",
  "招商银行上海分行营业部",
  "建设银行徐汇支行",
];

type FieldErrors = Partial<Record<"date" | "bank" | "amount", string>>;

export function ApprovalScreen({ orderKey }: { orderKey: string }) {
  const { getOrder, recordApproval } = useOrderStore();
  const order = getOrder(orderKey);
  const { toast } = useToast();

  const defaultBank = order ? order.bankFull ?? `${bankName(order.bankShort)}${order.branch ?? ""}` : "中国银行浦东分行";
  const defaultAmount = order?.approvedAmount ?? order?.approval?.amount ?? order?.amount ?? 0;

  const [passed, setPassed] = useState(true);
  const [date, setDate] = useState(order?.approval?.date ?? "2026-12-04");
  const bankOptions = Array.from(new Set([defaultBank, ...REVIEW_BANKS]));
  const [bank, setBank] = useState(defaultBank);
  const [amount, setAmount] = useState(String(defaultAmount));
  const [condition, setCondition] = useState<ApprovalCondition>(order?.approval?.condition ?? "收件收据放款");
  const [note, setNote] = useState(
    order?.approval?.note ?? "客户同意先放款后补收件收据；放款前由跟单人核对收件收据编号。",
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect -- 订单异步加载后回填表单，属于外部数据同步 */
  useEffect(() => {
    if (!order) return;
    setAmount(String(order.approvedAmount ?? order.approval?.amount ?? order.amount));
    setBank(order.bankFull ?? `${bankName(order.bankShort)}${order.branch ?? ""}`);
    setDate(order.approval?.date ?? "2026-12-04");
    setCondition(order.approval?.condition ?? "收件收据放款");
    // 仅在订单首次加载/阶段变化时回填，避免覆盖用户正在编辑的内容。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id, order?.stage]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!order) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">未找到该订单</p>
        <Link href="/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回订单名册
        </Link>
      </div>
    );
  }

  if (!order.orderNo) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">订单尚未签单确认</p>
        <p className="mt-1 text-[11px] text-muted-foreground">签单确认生成订单编号后，才能登记贷款合同审批结果。</p>
        <Link
          href={`/orders/${order.key}/sign-confirm`}
          className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline"
        >
          前往签单确认
        </Link>
      </div>
    );
  }

  const amountValue = passed ? Number(amount) : 0;
  const diff = amountValue - order.amount;
  const diffPercent = order.amount > 0 ? (diff / order.amount) * 100 : 0;
  const approvedTotal = passed ? amountValue : 0;
  const rebate = Math.round(approvedTotal * 10000 * 0.001);
  const quickAmounts = [order.amount - 80, order.amount - 30, order.amount];
  const submitOrderKey = order.key;
  const contractAmount = order.contractAmount;
  const salesName = order.sales;

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!date) next.date = "请选择审批通过日期";
    if (!bank) next.bank = "请选择再次确认银行";
    if (passed && (!amount || Number(amount) <= 0)) next.amount = "审批通过时金额必须大于 0";
    if (passed && Number(amount) > contractAmount) next.amount = "审批金额不得超过合同价";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      window.setTimeout(() => document.getElementById(next.amount ? "approval-amount" : next.date ? "approval-date" : "approval-bank")?.focus(), 0);
      return false;
    }
    return true;
  }

  async function submit() {
    if (!validate()) return;
    try {
      await recordApproval(submitOrderKey, amountValue, condition, note, bank, date);
      setSubmitted(true);
      toast({
        title: "审批结果已登记",
        description: `已通知 ${salesName} 复核业务确认；订单状态更新为贷款合同审批通过。`,
      });
    } catch (cause) {
      toast({ title: "登记失败", description: cause instanceof Error ? cause.message : "请稍后重试。", variant: "error" });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="APPROVAL · 登记审批"
        title="登记审批通过"
        badges={
          <>
            <Pill tone={submitted ? "green" : "amber"}>{submitted ? "审批已登记 · 待业务确认" : "未提交 · 待登记审批"}</Pill>
            <span className="font-mono text-[11px] text-muted-foreground">{order.orderNo}</span>
          </>
        }
        description={`${order.clientName} · ${bankName(order.bankShort)}${order.branch ?? "浦东分行"} · 跟单 ${order.owner || "唐思远"} · 签单 ${order.signDate ?? "2026-12-03"}`}
        actions={
          <>
            <Link
              href={`/orders/${order.key}`}
              className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              查看订单详情
            </Link>
            <ActionButton variant="secondary" size="sm" onClick={() => toast({ title: "已打开签单信息（演示）" })}>
              签单信息
            </ActionButton>
          </>
        }
        back={{ href: `/orders/${order.key}`, label: "返回订单详情" }}
      />

      <OrderStepper
        steps={[
          { label: "报单", hint: "预约已提交", state: "done" },
          { label: "派单", hint: "机构已分配", state: "done" },
          { label: "签单确认", hint: "订单已成立", state: "done" },
          { label: "贷款合同审批", hint: submitted ? "已登记 · 待业务确认" : "登记中", state: submitted ? "done" : "on" },
          { label: "放款", hint: submitted ? "待登记" : "待审批", state: "todo" },
          { label: "完结归档", hint: "待处理", state: "todo" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {submitted ? (
            <SuccessBanner
              title="审批结果已登记 · 等待报单人复核"
              description={
                <>
                  状态已更新为<strong className="font-semibold">贷款合同审批通过</strong>；已通知 {order.sales} 复核业务确认。
                  业务确认不阻塞放款，但会阻塞归档、结算与绩效。
                </>
              }
            >
              <ActionButton variant="secondary" size="sm" onClick={() => setSubmitted(false)}>
                更正登记
              </ActionButton>
              <Link
                href={`/orders/${order.key}/disbursement`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                去登记放款
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </SuccessBanner>
          ) : null}

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={1} title="审批结果" hint="审批通过 / 未通过均保留订单" />
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="审批结果">
                <ChoiceCard
                  checked={passed}
                  onClick={() => {
                    setPassed(true);
                    setErrors({});
                  }}
                  title="审批通过"
                  description="银行已出具批复，登记实际审批金额与放款条件。"
                  icon={<CheckCircle2 aria-hidden="true" className="size-4" />}
                />
                <ChoiceCard
                  checked={!passed}
                  onClick={() => {
                    setPassed(false);
                    setErrors({});
                  }}
                  title="审批未通过"
                  description="金额记为 0，订单保留；成本与案件材料不自动清空。"
                  icon={<CircleAlert aria-hidden="true" className="size-4" />}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="审批通过日期" htmlFor="approval-date" required error={errors.date}>
                  <Input
                    id="approval-date"
                    type="date"
                    value={date}
                    onChange={(event) => {
                      setDate(event.target.value);
                      setErrors((current) => ({ ...current, date: undefined }));
                    }}
                    aria-invalid={Boolean(errors.date)}
                  />
                </Field>
                <Field label="再次确认银行" htmlFor="approval-bank" required error={errors.bank}>
                  <Select
                    id="approval-bank"
                    controlSize="form"
                    value={bank}
                    onChange={(event) => {
                      setBank(event.target.value);
                      setErrors((current) => ({ ...current, bank: undefined }));
                    }}
                    aria-invalid={Boolean(errors.bank)}
                  >
                    {bankOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              {!passed ? (
                <div className="rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[10px] leading-[1.55] text-muted-foreground">
                  审批未通过时实际审批金额按 0 登记，订单不取消；如需终止订单，请走独立取消流程并填写原因。
                </div>
              ) : null}
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={2} title="实际审批金额" hint="与申请金额对比 · 万元" />
              <div className={cn("grid gap-4", passed ? "sm:grid-cols-[minmax(0,1fr)_280px]" : "")}>
                <div>
                  <div className="flex items-stretch">
                    <Input
                      id="approval-amount"
                      type="number"
                      min={0}
                      step={1}
                      value={passed ? amount : "0"}
                      disabled={!passed}
                      onChange={(event) => {
                        setAmount(event.target.value);
                        setErrors((current) => ({ ...current, amount: undefined }));
                      }}
                      aria-label="实际审批金额（万元）"
                      className="h-12 rounded-r-none text-[20px] font-semibold"
                      aria-invalid={Boolean(errors.amount)}
                    />
                    <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-4 text-[12px] font-medium text-muted-foreground">
                      万
                    </span>
                  </div>
                  {errors.amount ? <p className="mt-1 text-[11px] text-destructive">{errors.amount}</p> : null}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[9px] text-muted-foreground">快捷：</span>
                    {quickAmounts.map((item) => (
                      <button
                        key={item}
                        type="button"
                        disabled={!passed}
                        onClick={() => setAmount(String(item))}
                        className={cn(
                          "h-7 rounded-[5px] border px-2 text-[10px] font-medium disabled:opacity-40",
                          Number(amount) === item
                            ? "border-primary-border bg-primary-soft text-primary-text"
                            : "border-border bg-card text-muted-foreground hover:border-border-hover",
                        )}
                      >
                        {item} 万
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-[8px] bg-[#fbf9f7] p-3">
                  <Compare label="申请金额" value={formatWan(order.amount)} tone="muted" />
                  <Compare label="实际审批" value={passed ? formatWan(amountValue) : "0"} tone="strong" />
                  <Compare
                    label="差额"
                    value={`${diff > 0 ? "+" : ""}${formatWan(diff)}`}
                    tone={diff < 0 ? "negative" : diff > 0 ? "positive" : "muted"}
                    hint={passed ? `${diffPercent > 0 ? "+" : ""}${diffPercent.toFixed(1)}%` : "未通过"}
                  />
                </div>
              </div>
              <p className="flex items-start gap-1.5 text-[9px] leading-[1.5] text-muted-foreground">
                <Calculator aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                实际审批金额以银行批复为准；与申请金额的差额仅用于业务确认与返点测算，不修改原申请金额。
              </p>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={3} title="放款条件" hint="决定放款前需核验的材料" />
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="放款条件">
                {APPROVAL_CONDITIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-checked={condition === item}
                    onClick={() => setCondition(item)}
                    className={cn(
                      "rounded-[8px] border p-3 text-left focus-visible:outline-2 focus-visible:outline-primary-focus",
                      condition === item ? "border-primary bg-primary-soft/40" : "border-border bg-card hover:border-border-hover",
                    )}
                  >
                    <span className="flex items-center gap-2 text-[11px] font-semibold text-foreground">
                      <span
                        className={cn(
                          "flex size-3.5 items-center justify-center rounded-full border",
                          condition === item ? "border-primary" : "border-border-strong",
                        )}
                      >
                        {condition === item ? <span className="size-1.5 rounded-full bg-primary" /> : null}
                      </span>
                      {item}
                    </span>
                    <span className="mt-1 block text-[9px] leading-[1.5] text-muted-foreground">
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
              <SectionTitle index={4} title="备注" hint="选填 · 销售与财务可见" />
              <Field label="审批备注" htmlFor="approval-note" description={`最多 200 字 · ${note.length}/200`}>
                <Textarea
                  id="approval-note"
                  maxLength={200}
                  rows={3}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="记录银行批复要点、放款前需补的材料或与销售的沟通结论。"
                />
              </Field>
            </div>
          </OrderPanel>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">
              提交后订单状态变为<strong className="font-semibold text-foreground">贷款合同审批通过</strong>，并通知销售复核。
            </p>
            <div className="flex gap-2">
              {submitted ? (
                <>
                  <ActionButton variant="secondary" onClick={() => setSubmitted(false)}>
                    更正登记
                  </ActionButton>
                  <Link
                    href={`/orders/${order.key}/disbursement`}
                    className="inline-flex h-9 items-center rounded-[6px] bg-primary px-3.5 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                  >
                    去登记放款
                  </Link>
                </>
              ) : (
                <>
                  <ActionButton variant="secondary" onClick={() => toast({ title: "审批草稿已保存（演示）" })}>
                    保存草稿
                  </ActionButton>
                  <ActionButton onClick={submit}>提交审批结果</ActionButton>
                </>
              )}
            </div>
          </div>
        </div>
        <ApprovalRail
          order={order}
          submitted={submitted}
          approvedTotal={approvedTotal}
          rebate={rebate}
          defaultBank={defaultBank}
        />
      </div>
    </div>
  );
}

function ChoiceCard({
  checked,
  onClick,
  title,
  description,
  icon,
}: {
  checked: boolean;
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
      onClick={onClick}
      className={cn(
        "flex items-start gap-2.5 rounded-[8px] border p-3 text-left focus-visible:outline-2 focus-visible:outline-primary-focus",
        checked ? "border-primary bg-primary-soft/40" : "border-border bg-card hover:border-border-hover",
      )}
    >
      <span className={cn("mt-0.5 shrink-0", checked ? "text-primary-text" : "text-muted-foreground")}>{icon}</span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-[11px] font-semibold text-foreground">
          {title}
          {checked ? <span className="size-1.5 rounded-full bg-primary" /> : null}
        </span>
        <span className="mt-0.5 block text-[9px] leading-[1.5] text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}

function Compare({ label, value, tone, hint }: { label: string; value: string; tone: "muted" | "strong" | "negative" | "positive"; hint?: string }) {
  return (
    <div>
      <p className="text-[8.5px] text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-[13px] font-semibold",
          tone === "negative" && "text-[#990000]",
          tone === "positive" && "text-[#016630]",
          tone === "strong" && "text-foreground",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {value}
      </p>
      {hint ? <p className="text-[8px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}