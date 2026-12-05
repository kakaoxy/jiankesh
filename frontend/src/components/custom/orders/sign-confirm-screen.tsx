"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FileCheck2 } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  SectionTitle,
} from "@/components/custom/orders/order-ui";
import { AGENCIES } from "@/lib/orders/options";
import { bankBranchLabel, formatWan, todayISO } from "@/lib/orders/presentation";
import { useOrderStore } from "@/lib/orders/store";
import { SignConfirmAside, SignConfirmDialog } from "@/components/custom/orders/sign-confirm-aside";
import { SignSuccess } from "@/components/custom/orders/sign-success";
import type { Supervision } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

const SUPERVISION_TABS: Supervision[] = ["暂不确定", "不监管", "纯监管", "带押过户"];

type FieldErrors = Partial<Record<"date" | "time" | "address" | "cost" | "agency", string>>;

export function SignConfirmScreen({ orderKey }: { orderKey: string }) {
  const { getOrder, signOrder } = useOrderStore();
  const order = getOrder(orderKey);
  const { toast } = useToast();

  const [signDate, setSignDate] = useState(order?.signDate ?? "");
  const [signTime, setSignTime] = useState(order?.signTime ?? "");
  const [address, setAddress] = useState(order?.address ?? "");
  const [supervision, setSupervision] = useState<Supervision>(order?.supervision ?? "暂不确定");
  const [agency, setAgency] = useState(order?.agency ?? "");
  const [otherAgency, setOtherAgency] = useState("");
  const [costIncurred, setCostIncurred] = useState(order?.costIncurred ?? false);
  const [costAmount, setCostAmount] = useState(order?.costAmount ? String(order.costAmount) : "");
  const [costNote, setCostNote] = useState(order?.costNote ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect -- 订单异步加载后回填表单，属于外部数据同步 */
  useEffect(() => {
    if (!order) return;
    setSignDate(order.signDate ?? "");
    setSignTime(order.signTime ?? "");
    setAddress(order.address ?? "");
    setSupervision(order.supervision ?? "暂不确定");
    const savedAgency = order.agency ?? "";
    const known = (AGENCIES as readonly string[]).includes(savedAgency);
    setAgency(known || !savedAgency ? savedAgency : "其他机构");
    setOtherAgency(known ? "" : savedAgency);
    setCostIncurred(order.costIncurred ?? false);
    setCostAmount(order.costAmount ? String(order.costAmount) : "");
    setCostNote(order.costNote ?? "");
    // 仅在订单首次加载/阶段变化时回填，避免覆盖用户正在编辑的内容。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id, order?.stage]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!order) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">未找到该订单</p>
        <p className="mt-1 text-[11px] text-muted-foreground">订单可能已被取消，或尚未同步完成，请返回名册刷新重试。</p>
        <Link href="/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回订单名册
        </Link>
      </div>
    );
  }

  const signed = Boolean(order.orderNo) && order.stage !== "sign";
  const orderNo = order.orderNo ?? "提交后生成";
  const financeNo = order.financeOrderNo ?? "签单后生成";
  const policy = order.salesPolicy ?? "待补充";
  const rateMatch = policy.match(/(\d+(?:\.\d+)?)\s*(‰|%)/);
  const policyRate = rateMatch ? (rateMatch[2] === "‰" ? Number(rateMatch[1]) / 1000 : Number(rateMatch[1]) / 100) : 0;
  const rebate = Math.round(order.amount * 10000 * policyRate);
  const costValue = costIncurred ? Number(costAmount) || 0 : 0;
  const needsAgency = supervision === "纯监管" || supervision === "带押过户";

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!signDate) next.date = "请选择签单日期";
    else if (signDate > todayISO()) next.date = "签单日期不得晚于今天";
    if (!signTime) next.time = "请选择签单时间";
    if (!address.trim()) next.address = "请填写签单地址";
    if (costIncurred && costValue <= 0) next.cost = "有支出时成本金额必须大于 0";
    if (needsAgency && !agency) next.agency = "请选择监管机构";
    if (needsAgency && agency === "其他机构" && !otherAgency.trim()) next.agency = "请填写监管机构名称";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      const focusId = next.date ? "sign-date" : next.time ? "sign-time" : next.address ? "sign-address" : next.cost ? "sign-cost" : "sign-other-agency";
      window.setTimeout(() => document.getElementById(focusId)?.focus(), 0);
      return false;
    }
    return true;
  }

  const submitOrderKey = order.key;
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
    setSubmitting(true);
    try {
      const result = await signOrder(submitOrderKey, {
        signDate,
        signTime,
        address: address.trim(),
        loanMethod: orderLoanMethod,
        supervision,
        agency: needsAgency ? (agency === "其他机构" ? otherAgency.trim() : agency) : undefined,
        costIncurred,
        costAmount: costIncurred ? costValue : 0,
        costNote: costIncurred ? costNote : undefined,
      });
      setConfirmOpen(false);
      toast({ title: `签单确认已提交 · 订单编号 ${result.orderNo ?? orderNo}`, description: "订单已成立，财务订单与政策快照已生成。" });
    } catch (cause) {
      toast({ title: "签单确认失败", description: cause instanceof Error ? cause.message : "请稍后重试。", variant: "error" });
    } finally {
      setSubmitting(false);
    }
  }

  if (signed) {
    return (
      <SignSuccess
        order={order}
        orderNo={orderNo}
        financeNo={financeNo}
        signDate={signDate}
        signTime={signTime}
        costIncurred={costIncurred}
        costValue={costValue}
        address={address}
        supervision={supervision}
        agency={agency}
        otherAgency={otherAgency}
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="SIGNING · 签单确认"
        title="签单确认"
        badges={
          <>
            <Pill tone="blue">待签单确认</Pill>
            <span className="font-mono text-[11px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
          </>
        }
        description={`${order.clientName} · ${order.store || "门店未登记"} · ${order.bankShort || "银行未登记"}${order.branch ? ` ${order.branch}` : ""} · 预约 ${order.appointmentDate ? `${order.appointmentDate}${order.appointmentTime ? ` ${order.appointmentTime}` : ""}` : "未登记"}`}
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
          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={1} title="签单信息" hint="带 * 为必填 · 日期不得晚于今天" />
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="签单日期" htmlFor="sign-date" required error={errors.date}>
                  <Input
                    id="sign-date"
                    type="date"
                    value={signDate}
                    max={todayISO()}
                    onChange={(event) => {
                      setSignDate(event.target.value);
                      setErrors((current) => ({ ...current, date: undefined }));
                    }}
                    aria-invalid={Boolean(errors.date)}
                  />
                </Field>
                <Field label="签单时间" htmlFor="sign-time" required error={errors.time}>
                  <Input
                    id="sign-time"
                    type="time"
                    value={signTime}
                    onChange={(event) => {
                      setSignTime(event.target.value);
                      setErrors((current) => ({ ...current, time: undefined }));
                    }}
                    aria-invalid={Boolean(errors.time)}
                  />
                </Field>
                <Field label="报单门店" htmlFor="sign-store" description="来自报单 · 只读">
                  <Input id="sign-store" value={order.store} readOnly />
                </Field>
              </div>
              <Field label="签单地址" htmlFor="sign-address" required error={errors.address}>
                <Input
                  id="sign-address"
                  value={address}
                  onChange={(event) => {
                    setAddress(event.target.value);
                    setErrors((current) => ({ ...current, address: undefined }));
                  }}
                  placeholder="填写本次签约的详细地址"
                  aria-invalid={Boolean(errors.address)}
                />
              </Field>

              <div className="rounded-[8px] bg-[#fbf9f7] px-3.5 py-3">
                <InfoGrid
                  columns={3}
                  items={[
                    { label: "销售人", value: order.sales },
                    { label: "贷款方式", value: order.loanMethod ?? "—" },
                    { label: "贷款套数", value: order.loanCount ?? "—" },
                    { label: "合同价", value: `${formatWan(order.contractAmount)} 万` },
                    { label: "申请金额", value: `${formatWan(order.amount)} 万` },
                    {
                      label: "首付比例",
                      value: `${Math.round(((order.contractAmount - order.amount) / order.contractAmount) * 100)}%`,
                    },
                  ]}
                />
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={2} title="客户信息" hint="来自报单 · 按权限脱敏" />
              <div className="grid gap-3 rounded-[8px] bg-[#fbf9f7] p-3.5 sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <p className="text-[9px] text-muted-foreground">主贷人</p>
                  <p className="mt-1 flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
                    {order.clientName}
                    <span className="rounded-[4px] bg-primary-soft px-1.5 py-0.5 text-[8px] font-medium text-primary-text">主贷人</span>
                  </p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground">证件号码</p>
                  <p className="mt-1 font-mono text-[11px] text-foreground">{order.clientIdCard}</p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground">婚姻 / 工作</p>
                  <p className="mt-1 text-[11px] text-foreground">
                    {order.clientMarriage ?? "—"} · {order.clientWork ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground">手机号码</p>
                  <p className="mt-1 font-mono text-[11px] text-foreground">{order.clientPhone}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                <FileCheck2 aria-hidden="true" className="size-3.5 text-[#059669]" />
                <span className="font-semibold text-foreground">附件 {order.attachments?.length ?? 0} 份</span>
                {(order.attachments ?? []).length > 0 ? (
                  (order.attachments ?? []).slice(0, 5).map((item) => (
                    <span key={item.id} className="rounded-[4px] border border-[#b8e6c9] bg-[#e7f8ec] px-1.5 py-0.5 text-[8.5px] text-[#016630]">
                      {item.fileName}
                    </span>
                  ))
                ) : (
                  <span className="text-muted-foreground">暂无附件，可在订单详情补充</span>
                )}
              </div>
            </div>
          </OrderPanel>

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
                <button
                  type="button"
                  onClick={() => toast({ title: "已签单订单改派需跟单主管审批", description: "请前往订单详情提交改派申请。" })}
                  className="inline-flex h-8 items-center rounded-[6px] border border-border-strong px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                >
                  申请改派
                </button>
              </div>
              <InfoGrid
                columns={3}
                items={[
                  { label: "信贷员", value: order.officer ?? "未分配" },
                  { label: "信贷员电话", value: order.officerPhone ?? "—" },
                  { label: "给销售政策", value: policy },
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
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-[6px]">
                  <span className="text-xs font-semibold text-foreground">
                    监管情况<span className="ml-[2px] text-primary">*</span>
                  </span>
                  <div
                    className="inline-flex h-9 w-full max-w-[400px] rounded-[7px] border border-[#d9d3cc] bg-[#f7f4f1] p-0.5"
                    role="tablist"
                    aria-label="监管情况"
                  >
                    {SUPERVISION_TABS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        role="tab"
                        aria-selected={supervision === item}
                        onClick={() => setSupervision(item)}
                        className={cn(
                          "h-8 flex-1 rounded-[5px] px-2 text-[10px] whitespace-nowrap",
                          supervision === item
                            ? "border border-primary-border bg-card font-semibold text-primary-text"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                {needsAgency ? (
                  <Field label="监管机构" htmlFor="sign-agency" required error={errors.agency}>
                    <Select id="sign-agency" controlSize="form" value={agency} onChange={(event) => setAgency(event.target.value)}>
                      <option value="">请选择</option>
                      {AGENCIES.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                      <option value="其他机构">其他机构</option>
                    </Select>
                  </Field>
                ) : null}
              </div>
              {needsAgency ? (
                <div className="flex flex-col gap-3">
                  {agency === "其他机构" ? (
                    <Field label="机构名称" htmlFor="sign-other-agency" required error={errors.agency}>
                      <Input
                        id="sign-other-agency"
                        value={otherAgency}
                        onChange={(event) => {
                          setOtherAgency(event.target.value);
                          setErrors((current) => ({ ...current, agency: undefined }));
                        }}
                        placeholder="填写监管机构全称"
                        aria-invalid={Boolean(errors.agency)}
                      />
                    </Field>
                  ) : null}
                  <p className="text-[9.5px] leading-[1.5] text-muted-foreground">
                    监管机构将写入合同与财务订单；带押过户需同时确认原贷款结清方式。
                  </p>
                </div>
              ) : (
                <p className="text-[9.5px] leading-[1.5] text-muted-foreground">
                  不监管或暂不确定时合同不写入监管机构；财务订单仍保留监管情况字段，归档前需复核。
                </p>
              )}
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={5} title="成本信息" hint="计入其他成本 · 单笔归集" />
              <div className="inline-flex w-full max-w-[280px] rounded-[7px] bg-[#f7f4f1] p-0.5" role="tablist" aria-label="是否有支出">
                {[
                  { value: true, label: "有支出" },
                  { value: false, label: "无支出" },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="tab"
                    aria-selected={costIncurred === item.value}
                    onClick={() => {
                      setCostIncurred(item.value);
                      setErrors((current) => ({ ...current, cost: undefined }));
                    }}
                    className={cn(
                      "h-8 flex-1 rounded-[6px] text-[10px]",
                      costIncurred === item.value
                        ? "border border-primary-border bg-card font-semibold text-primary-text"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {costIncurred ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)]">
                    <Field label="成本金额" htmlFor="sign-cost" required error={errors.cost}>
                      <div className="flex items-stretch">
                        <Input
                          id="sign-cost"
                          type="number"
                          min={0}
                          step={100}
                          value={costAmount}
                          onChange={(event) => {
                            setCostAmount(event.target.value);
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
                  <Field label="成本备注" htmlFor="sign-cost-note" description={`最多 120 字 · ${costNote.length}/120`}>
                    <Textarea
                      id="sign-cost-note"
                      maxLength={120}
                      rows={2}
                      value={costNote}
                      onChange={(event) => setCostNote(event.target.value)}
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
                提交并生成编号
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
          signDate={signDate}
          costIncurred={costIncurred}
          costValue={costValue}
          address={address}
          supervision={supervision}
          agency={needsAgency ? (agency === "其他机构" ? otherAgency : agency) : supervision}
        />
      </div>

      <SignConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        order={order}
        orderNo={orderNo}
        signDate={signDate}
        signTime={signTime}
        costIncurred={costIncurred}
        costValue={costValue}
        onConfirm={confirmSign}
      />
    </div>
  );
}
