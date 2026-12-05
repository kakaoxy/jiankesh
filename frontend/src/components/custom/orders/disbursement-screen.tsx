"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CircleAlert, FileImage, FileText, Paperclip, ShieldCheck, Upload } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Checkbox, Field, Input, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
  KV,
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  RailCard,
  SectionTitle,
  SuccessBanner,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { bankBranchLabel, CONFIRM_LABELS, CONFIRM_TONES, financialOrderNo, formatWan } from "@/lib/orders/presentation";
import { useOrderStore } from "@/lib/orders/store";
import { cn } from "@/lib/utils";

type FieldErrors = Partial<Record<"date" | "amount" | "checklist" | "note", string>>;

export function DisbursementScreen({ orderKey }: { orderKey: string }) {
  const { getOrder, recordDisbursement } = useOrderStore();
  const order = getOrder(orderKey);
  const { toast } = useToast();

  const approved = order?.approvedAmount ?? order?.approval?.amount ?? 0;
  const [date, setDate] = useState(order?.disbursement?.date ?? "2026-12-05");
  const [amount, setAmount] = useState(String(order?.disbursement?.amount ?? approved));
  const [note, setNote] = useState(order?.disbursement?.note ?? "");
  const [checklist, setChecklist] = useState<[boolean, boolean, boolean]>(order?.disbursement?.checklist ?? [true, true, true]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect -- 订单异步加载后回填表单，属于外部数据同步 */
  useEffect(() => {
    if (!order) return;
    setDate(order.disbursement?.date ?? new Date().toISOString().slice(0, 10));
    setAmount(String(order.disbursement?.amount ?? order.approvedAmount ?? order.approval?.amount ?? 0));
    setNote(order.disbursement?.note ?? "");
    setChecklist(order.disbursement?.checklist ?? [true, true, true]);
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

  if (!order.orderNo || !order.approval) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">尚无审批通过记录</p>
        <p className="mt-1 text-[11px] text-muted-foreground">请先登记贷款合同审批通过结果，再登记银行放款。</p>
        <Link
          href={order.orderNo ? `/orders/${order.key}/approval` : `/orders/${order.key}/sign-confirm`}
          className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline"
        >
          {order.orderNo ? "前往登记审批" : "前往签单确认"}
        </Link>
      </div>
    );
  }

  const amountValue = Number(amount) || 0;
  const diff = amountValue - approved;
  const mismatch = amountValue > 0 && Math.abs(diff) > 0.009;
  const confirm = order.businessConfirm ?? "pending";
  const confirmInfo = CONFIRM_LABELS[confirm];
  const condition = order.approval.condition;
  const financeNo = financialOrderNo(order.orderNo);
  const orderKeyValue = order.key;

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!date) next.date = "请选择放款日期";
    if (!amount || amountValue <= 0) next.amount = "放款金额必须大于 0";
    if (!mismatch && !checklist.every(Boolean)) next.checklist = "请完成全部核对项后再提交";
    if (mismatch && !note.trim()) next.note = "放款金额与审批金额不一致时，备注必填";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit() {
    if (!validate()) return;
    try {
      await recordDisbursement(orderKeyValue, amountValue, note, date);
      setSubmitted(true);
      toast({ title: "放款已登记", description: "销售端与财务已同步，订单进入已放款状态。" });
    } catch (cause) {
      toast({ title: "登记失败", description: cause instanceof Error ? cause.message : "请稍后重试。", variant: "error" });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="DISBURSEMENT · 登记放款"
        title="登记放款"
        badges={
          <>
            <Pill tone="violet">贷款合同审批通过</Pill>
            <Pill tone={submitted ? "green" : "amber"}>{submitted ? "已放款 · 待归档" : "待登记放款"}</Pill>
            <span className="font-mono text-[11px] text-muted-foreground">{order.orderNo}</span>
          </>
        }
        description={`${order.clientName} · 实际审批 ${formatWan(approved)} 万 · 放款条件 ${condition} · 跟单 ${order.owner || "唐思远"}`}
        actions={
          <>
            <Link
              href={`/orders/${order.key}`}
              className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              查看订单详情
            </Link>
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() => toast({ title: "已打开审批记录（演示）", description: "2026-12-04 · 中国银行浦东分行 · 900 万" })}
            >
              审批记录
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
          { label: "贷款合同审批", hint: "审批已登记", state: "done" },
          { label: "放款", hint: submitted ? "已登记" : "登记中", state: submitted ? "done" : "on" },
          { label: "完结归档", hint: confirm === "confirmed" ? "待归档" : "待业务确认", state: "todo" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {submitted ? (
            <SuccessBanner
              title="放款已登记 · 订单进入已放款"
              description={
                <>
                  ¥{formatWan(amountValue)} 万已于 {date} 登记；销售端与财务已同步。
                  业务确认仍为<strong className="font-semibold">{confirmInfo}</strong>
                  {confirm === "pending" ? "，不阻塞放款，但会锁定归档、结算与绩效。" : "。"}
                </>
              }
            >
              <ActionButton variant="secondary" size="sm" onClick={() => setSubmitted(false)}>
                更正登记
              </ActionButton>
              <Link
                href={`/sales/orders/${order.key}`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                查看业务确认
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </SuccessBanner>
          ) : null}

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={1} title="放款信息" hint="以银行回单为准" />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="放款日期" htmlFor="disbursement-date" required error={errors.date}>
                  <Input
                    id="disbursement-date"
                    type="date"
                    value={date}
                    onChange={(event) => {
                      setDate(event.target.value);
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
                    {condition} · {condition === "收件收据放款" ? "需核验收件收据编号" : "需取得新产证并完成抵押登记"}
                  </div>
                </Field>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">
                  实际放款金额 <span className="text-primary-text">*</span>
                </p>
                <div className="flex items-stretch">
                  <Input
                    id="disbursement-amount"
                    type="number"
                    min={0}
                    step={1}
                    value={amount}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      setErrors((current) => ({ ...current, amount: undefined, note: undefined }));
                    }}
                    aria-label="实际放款金额（万元）"
                    aria-invalid={Boolean(errors.amount)}
                    className="h-12 rounded-r-none text-[20px] font-semibold"
                  />
                  <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-4 text-[12px] font-medium text-muted-foreground">
                    万
                  </span>
                </div>
                {errors.amount ? <p className="mt-1 text-[11px] text-destructive">{errors.amount}</p> : null}
                <div className="mt-2 rounded-[8px] bg-[#fbf9f7] px-3 py-2.5">
                  <InfoGrid
                    columns={3}
                    items={[
                      { label: "审批金额", value: `${formatWan(approved)} 万` },
                      { label: "实际放款", value: `${formatWan(amountValue)} 万` },
                      {
                        label: "差额",
                        value: `${diff > 0 ? "+" : ""}${formatWan(diff)} 万`,
                        hint: mismatch ? "需备注说明" : "与审批一致",
                      },
                    ]}
                  />
                </div>
                {mismatch ? (
                  <div className="mt-2 flex items-start gap-2 rounded-[7px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2 text-[10px] leading-[1.55] text-[#8a5300]">
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    放款金额与审批金额不一致：请核对银行回单，并在备注中说明差额原因；第 3 项核对将标记为异常。
                  </div>
                ) : null}
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={2} title="放款核对" hint="逐项确认后才能提交" />
              <div className="space-y-2">
                <CheckRow
                  checked={checklist[0]}
                  onChange={(checked) => setChecklist([checked, checklist[1], checklist[2]])}
                  label="已收到银行放款回单"
                  hint="回单金额、日期与本次登记一致"
                />
                <CheckRow
                  checked={checklist[1]}
                  onChange={(checked) => setChecklist([checklist[0], checked, checklist[2]])}
                  label="收件收据编号已核验"
                  hint="SL20261205031 · 与放款条件对应的材料"
                />
                <CheckRow
                  checked={mismatch ? false : checklist[2]}
                  disabled={mismatch}
                  onChange={(checked) => setChecklist([checklist[0], checklist[1], checked])}
                  label="放款金额已与审批金额核对"
                  hint={mismatch ? "不一致 · 待人工复核，本次提交将记录异常" : "金额一致"}
                  tone={mismatch ? "error" : "default"}
                />
              </div>
              {errors.checklist ? <p className="text-[11px] text-destructive">{errors.checklist}</p> : null}

              <div className="border-t border-divider-users pt-3">
                <p className="mb-2 flex items-center gap-1.5 text-[10px] font-medium text-foreground">
                  <Paperclip aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  放款凭证
                  <span className="text-[9px] font-normal text-muted-foreground">选填 · T# 本地占位，不上传真实文件</span>
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Attachment icon="pdf" name="放款回单.pdf" meta="1.2 MB · 待上传" />
                  <Attachment icon="image" name="收件收据.jpg" meta="860 KB · 待上传" />
                </div>
                <button
                  type="button"
                  onClick={() => toast({ title: "演示环境：文件上传未接入对象存储", description: "正式环境将使用对象存储并保留审计记录。" })}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-[7px] border border-dashed border-border-strong py-2.5 text-[10px] text-muted-foreground hover:border-primary-border hover:text-primary-text focus-visible:outline-2 focus-visible:outline-primary-focus"
                >
                  <Upload aria-hidden="true" className="size-3.5" />
                  上传其他凭证
                </button>
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={3} title="备注" hint={mismatch ? "金额不一致时必填" : "选填 · 销售与财务可见"} />
              <Field
                label="放款备注"
                htmlFor="disbursement-note"
                required={mismatch}
                error={errors.note}
                description={`最多 200 字 · ${note.length}/200`}
              >
                <Textarea
                  id="disbursement-note"
                  maxLength={200}
                  rows={3}
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value);
                    setErrors((current) => ({ ...current, note: undefined }));
                  }}
                  placeholder={mismatch ? "必填：请说明放款金额与审批金额不一致的原因。" : "记录放款到账情况、凭证编号或与销售的沟通结论。"}
                  aria-invalid={Boolean(errors.note)}
                />
              </Field>
            </div>
          </OrderPanel>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">
              提交后订单进入<strong className="font-semibold text-foreground">已放款</strong>，并同步销售端与财务。
            </p>
            <div className="flex gap-2">
              {submitted ? (
                <>
                  <ActionButton variant="secondary" onClick={() => setSubmitted(false)}>
                    更正登记
                  </ActionButton>
                  <Link
                    href={`/sales/orders/${order.key}`}
                    className="inline-flex h-9 items-center rounded-[6px] bg-primary px-3.5 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                  >
                    查看业务确认
                  </Link>
                </>
              ) : (
                <>
                  <ActionButton variant="secondary" onClick={() => toast({ title: "放款草稿已保存（演示）" })}>
                    暂存草稿
                  </ActionButton>
                  <ActionButton onClick={submit}>提交放款登记</ActionButton>
                </>
              )}
            </div>
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-3.5">
          <RailCard title="订单摘要">
            <div className="space-y-0">
              <KV label="订单编号">
                <span className="font-mono">{order.orderNo}</span>
              </KV>
              <KV label="主贷人">{order.clientName} · {order.loanCount}</KV>
              <KV label="签单机构">{bankBranchLabel(order.bankShort, order.branch ?? "浦东分行")}</KV>
              <KV label="申请 / 审批">{formatWan(order.amount)} / {formatWan(approved)} 万</KV>
              <KV label="放款条件">{condition}</KV>
              <KV label="财务订单">
                <span className="font-mono">{financeNo}</span>
              </KV>
              <KV label="放款状态">
                {submitted ? <span className="text-[#016630]">已登记 · {date}</span> : <span className="text-[#8a5300]">未登记</span>}
              </KV>
            </div>
          </RailCard>

          <RailCard title="业务确认待复核">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-medium text-foreground">复核人 {order.sales}</p>
                <p className="mt-0.5 text-[9px] text-muted-foreground">实际审批 {formatWan(approved)} 万 · 成本 {formatWan(order.costAmount ?? 0)} 元</p>
              </div>
              <Pill tone={CONFIRM_TONES[confirm]}>{confirmInfo}</Pill>
            </div>
            <p className="mt-2 text-[9px] leading-[1.55] text-muted-foreground">
              {confirm === "confirmed"
                ? "销售已确认，归档、结算与绩效已解锁。"
                : "未确认不阻塞放款，但会锁定归档、结算与绩效；可提醒销售复核。"}
            </p>
            {confirm === "pending" ? (
              <button
                type="button"
                onClick={() => toast({ title: `已提醒 ${order.sales} 复核业务确认` })}
                className="mt-2 inline-flex text-[9px] font-semibold text-primary-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                提醒销售复核
              </button>
            ) : null}
          </RailCard>

          <RailCard title="提交后影响">
            <ol className="space-y-2.5 text-[9.5px] leading-[1.5] text-muted-foreground">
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
                金额与审批不一致时保留异常标记，进入财务人工复核。
              </li>
              <li className="flex gap-2">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-primary" />
                归档与结算仍取决于销售业务确认结果。
              </li>
            </ol>
          </RailCard>

          <RailCard title="登记口径">
            <ul className="space-y-1.5 text-[9px] leading-[1.5] text-muted-foreground">
              <li>· 放款日期不得晚于今天，不得早于审批通过日期。</li>
              <li>· 金额以银行回单为准，精确到元，页面以万元展示。</li>
              <li>· 收件收据放款必须在放款前核验收件编号。</li>
            </ul>
          </RailCard>

          <WarningBanner>
            放款登记会写入订单与财务订单，并同步销售端；银行回单与收件收据附件当前仍为演示上传。
          </WarningBanner>
        </aside>
      </div>
    </div>
  );
}

function CheckRow({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
  tone = "default",
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint: string;
  disabled?: boolean;
  tone?: "default" | "error";
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-[8px] border px-3 py-2.5",
        disabled ? "cursor-not-allowed border-[#f5b5b5] bg-[#fff9f8]" : "border-border bg-card hover:border-border-hover",
        tone === "error" && "border-[#f5b5b5] bg-[#fff9f8]",
      )}
    >
      <Checkbox checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span className="min-w-0">
        <span className={cn("block text-[10.5px] font-medium", tone === "error" ? "text-[#990000]" : "text-foreground")}>{label}</span>
        <span className="mt-0.5 block text-[9px] text-muted-foreground">{hint}</span>
      </span>
      {checked ? <ShieldCheck aria-hidden="true" className="ml-auto mt-0.5 size-3.5 shrink-0 text-[#059669]" /> : null}
    </label>
  );
}

function Attachment({ icon, name, meta }: { icon: "pdf" | "image"; name: string; meta: string }) {
  return (
    <div className="flex items-center gap-2 rounded-[7px] border border-border bg-secondary px-2.5 py-2">
      {icon === "pdf" ? (
        <FileText aria-hidden="true" className="size-4 shrink-0 text-[#990000]" />
      ) : (
        <FileImage aria-hidden="true" className="size-4 shrink-0 text-[#1246a8]" />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[9.5px] font-medium text-foreground">{name}</p>
        <p className="text-[8.5px] text-muted-foreground">{meta}</p>
      </div>
    </div>
  );
}
