"use client";

import Link from "next/link";
import { useState } from "react";
import {
  BadgePercent,
  CheckCircle2,
  ChevronLeft,
  CircleAlert,
  Clock3,
  Landmark,
  MessageSquare,
  Phone,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { useToast } from "@/components/custom/toast";
import { cn } from "@/lib/utils";
import { bankName, CONFIRM_LABELS, CONFIRM_TONES, financialOrderNo, formatWan } from "@/lib/orders/presentation";
import { SalesReviewDialogs } from "@/components/custom/orders/sales-review-dialogs";
import { Rail, ReviewItem, SalesInfo, SalesInfoGrid, SalesSteps, StatusLine, Timeline } from "@/components/custom/orders/sales-review-parts";
import { useOrderStore } from "@/lib/orders/store";
import type { BusinessConfirmStatus } from "@/lib/orders/types";


export function SalesReviewScreen({ orderKey }: { orderKey: string }) {
  const { getOrder, setBusinessConfirm } = useOrderStore("sales");
  const order = getOrder(orderKey);
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState("");

  if (!order) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">未找到该订单</p>
        <Link href="/sales/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回我的订单
        </Link>
      </div>
    );
  }

  if (!order.orderNo || !order.approval) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">暂无待复核的业务确认</p>
        <p className="mt-1 text-[11px] text-muted-foreground">贷款合同审批通过后，这里会显示银行批复金额、放款条件与成本，供您确认。</p>
        <Link href="/sales/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回我的订单
        </Link>
      </div>
    );
  }

  const status: BusinessConfirmStatus = order.businessConfirm ?? "pending";
  const approved = order.approvedAmount ?? order.approval.amount;
  const condition = order.approval.condition;
  const cost = order.costAmount ?? 0;
  const financeNo = financialOrderNo(order.orderNo);
  const rebate = Math.round(approved * 10000 * 0.001);
  const orderKeyValue = order.key;
  const disbursementLabel = order.stage === "disbursed" || order.stage === "done" ? "已放款" : "放款待登记";

  async function confirm() {
    try {
      await setBusinessConfirm(orderKeyValue, "confirmed");
      setConfirmOpen(false);
      toast({ title: "业务确认已确认", description: "归档、结算与绩效已解锁；订单状态保持已放款/审批通过。" });
    } catch (cause) {
      toast({ title: "确认失败", description: cause instanceof Error ? cause.message : "请稍后重试。", variant: "error" });
    }
  }

  async function reject() {
    if (!rejectReason.trim()) {
      setRejectError("请填写驳回原因");
      return;
    }
    try {
      await setBusinessConfirm(orderKeyValue, "rejected", rejectReason.trim());
      setRejectOpen(false);
      setRejectError("");
      toast({ title: "业务确认已驳回", description: "订单不会取消，放款登记不受影响；已通知跟单人修正。" });
    } catch (cause) {
      toast({ title: "驳回失败", description: cause instanceof Error ? cause.message : "请稍后重试。", variant: "error" });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link
          href="/sales/orders"
          className="mb-3 inline-flex h-7 items-center gap-1 rounded-[6px] pr-2 text-[10px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          <ChevronLeft aria-hidden="true" className="size-3.5" />
          我的订单
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[9px] font-semibold tracking-[0.18em] text-primary-text uppercase">BUSINESS CONFIRM · 业务确认</p>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-[25px] leading-none font-semibold tracking-[-0.02em] text-foreground">{order.orderNo}</h1>
              <span className="inline-flex h-[21px] items-center rounded-full bg-[#f3ecff] px-2 text-[9px] font-medium text-[#6b21a8]">贷款合同审批通过</span>
              <span
                className={cn(
                  "inline-flex h-[21px] items-center gap-1 rounded-full px-2 text-[9px] font-medium",
                  status === "pending" && "bg-primary-soft text-primary-text",
                  status === "confirmed" && "bg-[#e7f8ec] text-[#016630]",
                  status === "rejected" && "bg-primary-soft text-primary-text",
                )}
              >
                <span className="size-1 rounded-full bg-current" />
                {status === "pending" ? "待您复核" : CONFIRM_LABELS[status]}
              </span>
            </div>
            <p className="mt-2 text-[11px] leading-[1.55] text-muted-foreground">
              实际审批 <strong className="font-semibold text-foreground">{formatWan(approved)} 万</strong> · {condition} · 成本{" "}
              <strong className="font-semibold text-foreground">{formatWan(cost)} 元</strong>。请确认银行批复口径与成本，确认后归档、结算与绩效解锁。
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
              <span>{order.clientName}</span>
              <span aria-hidden="true">·</span>
              <span>{bankName(order.bankShort)}</span>
              <span aria-hidden="true">·</span>
              <span>签单 {order.signDate ?? "2026-12-03"}</span>
              <span aria-hidden="true">·</span>
              <span>跟单 {order.owner}</span>
              <span aria-hidden="true">·</span>
              <span>{disbursementLabel}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => toast({ title: `已提醒跟单人 ${order.owner}`, description: "跟单人会在工作台收到消息提醒。" })}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-[6px] border border-border-strong bg-card px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <Phone aria-hidden="true" className="size-3.5" />
              联系跟单人
            </button>
            {status === "pending" ? (
              <ActionButton onClick={() => setConfirmOpen(true)}>确认无误</ActionButton>
            ) : null}
          </div>
        </div>
      </div>

      <SalesSteps order={order} status={status} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-3.5">
          <section
            className={cn(
              "overflow-hidden rounded-[10px] border bg-card",
              status === "confirmed" ? "border-[#b8e6c9]" : "border-primary-border",
            )}
          >
            <div
              className={cn(
                "flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3.5",
                status === "confirmed" ? "border-[#d9f0e1] bg-[#f7fdf9]" : "border-primary-border/70 bg-[#fffafa]",
              )}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={cn(
                    "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full",
                    status === "confirmed" ? "bg-[#e7f8ec] text-[#016630]" : "bg-primary-soft text-primary-text",
                  )}
                >
                  {status === "confirmed" ? (
                    <CheckCircle2 aria-hidden="true" className="size-4" />
                  ) : status === "rejected" ? (
                    <XCircle aria-hidden="true" className="size-4" />
                  ) : (
                    <CircleAlert aria-hidden="true" className="size-4" />
                  )}
                </span>
                <div>
                  <h2 className="text-[13px] font-semibold text-foreground">
                    {status === "pending" ? "请复核业务确认" : status === "confirmed" ? "业务确认已确认" : "业务确认已驳回"}
                  </h2>
                  <p className="mt-0.5 text-[9.5px] text-muted-foreground">
                    {status === "pending"
                      ? "提交于 2026-12-04 17:20 · 跟单人唐思远 · 已等待 26 小时"
                      : status === "confirmed"
                        ? "您已于今天 11:32 确认 · 归档、结算与绩效已解锁"
                        : "您已于今天 11:32 驳回 · 等待跟单人修正后重新提交"}
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  "inline-flex h-[19px] items-center gap-1 rounded-full px-1.5 text-[9px] font-medium",
                  status === "confirmed" ? "bg-[#e7f8ec] text-[#016630]" : "bg-primary-soft text-primary-text",
                )}
              >
                <span className="size-1 rounded-full bg-current" />
                {CONFIRM_LABELS[status]}
              </span>
            </div>

            <div className="px-4 py-4">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <ReviewItem label="实际审批金额" value={`${formatWan(approved)} 万`} hint={`申请 ${formatWan(order.amount)} 万 · 差额 -${formatWan(order.amount - approved)} 万`} />
                <ReviewItem label="放款条件" value={condition} hint={condition === "收件收据放款" ? "放款前需补齐收件收据" : "放款前需取得新产证"} />
                <ReviewItem label="成本金额" value={`${formatWan(cost)} 元`} hint="评估费 3,000 + 登记公证 9,000" />
              </div>
              {status === "rejected" ? (
                <div className="mt-3 rounded-[7px] border border-primary-border bg-[#fff9f8] px-3 py-2 text-[9.5px] leading-[1.55] text-[#990000]">
                  驳回原因：实际金额与银行批复不一致，请跟单人核对后重新提交。
                </div>
              ) : null}
              <p className="mt-3 border-t border-divider-users pt-2.5 text-[9px] leading-[1.6] text-muted-foreground">
                确认后以上三项锁定，订单进入可归档、结算与绩效计算；驳回需说明原因，订单不会取消，放款登记不受影响。
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider-users px-4 py-2.5">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[9px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck aria-hidden="true" className="size-3" />
                  销售可见
                </span>
                <span>{bankName(order.bankShort)}</span>
                <span>·</span>
                <span>实际审批 {formatWan(approved)} 万</span>
                <span>·</span>
                <span>成本 {formatWan(cost)} 元</span>
              </p>
              <div className="flex gap-2">
                {status === "pending" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setRejectOpen(true)}
                      className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                    >
                      驳回
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmOpen(true)}
                      className="inline-flex h-[30px] items-center rounded-[6px] bg-primary px-2.5 text-[10px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                    >
                      确认无误
                    </button>
                  </>
                ) : status === "rejected" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        void setBusinessConfirm(orderKeyValue, "pending").catch((cause) => {
                          toast({ title: "撤销失败", description: cause instanceof Error ? cause.message : "请稍后重试。", variant: "error" });
                        });
                        toast({ title: "已撤销驳回", description: "业务确认回到待复核状态。" });
                      }}
                      className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                    >
                      撤销驳回
                    </button>
                    <button
                      type="button"
                      onClick={() => toast({ title: `已提醒跟单人 ${order.owner}` })}
                      className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                    >
                      联系跟单人
                    </button>
                  </>
                ) : (
                  <>
                    <span className="inline-flex h-[30px] items-center gap-1 rounded-[6px] bg-[#e7f8ec] px-2.5 text-[10px] font-semibold text-[#016630]">
                      <CheckCircle2 aria-hidden="true" className="size-3" />
                      已确认 · 待放款
                    </span>
                    <button
                      type="button"
                      onClick={() => toast({ title: `已提醒跟单人 ${order.owner}` })}
                      className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                    >
                      联系跟单人
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-[10px] border border-border bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3">
              <h2 className="text-[12px] font-semibold text-foreground">订单信息</h2>
              <span className="text-[9px] text-muted-foreground">签单确认后只读</span>
            </div>
            <div className="px-4 py-3.5">
              <SalesInfoGrid
                items={[
                  { label: "订单编号", value: order.orderNo, mono: true },
                  { label: "签单时间", value: `${order.signDate ?? "2026-12-03"} ${order.signTime ?? "14:30"}` },
                  { label: "签单门店", value: order.store },
                  { label: "销售人", value: order.sales },
                  { label: "贷款方式", value: `${order.loanMethod} · ${order.loanCount}` },
                  { label: "合同价", value: `${formatWan(order.contractAmount)} 万` },
                  { label: "申请金额", value: `${formatWan(order.amount)} 万` },
                  { label: "首付", value: `${formatWan(order.contractAmount - order.amount)} 万 · ${(((order.contractAmount - order.amount) / order.contractAmount) * 100).toFixed(1)}%` },
                  { label: "当前状态", value: status === "rejected" ? "业务确认已驳回" : status === "confirmed" ? "业务确认已确认" : "贷款合同审批通过" },
                  { label: "物业地址", value: order.address ?? "未提供", full: true },
                ]}
              />
            </div>
          </section>

          <section className="rounded-[10px] border border-border bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-3">
              <h2 className="text-[12px] font-semibold text-foreground">签单银行</h2>
              <span className="inline-flex h-[19px] items-center gap-1 rounded-full bg-[#e7f8ec] px-1.5 text-[9px] font-medium text-[#016630]">
                <span className="size-1 rounded-full bg-current" />已分配
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 items-center justify-center rounded-[8px] border border-border bg-white text-[12px] font-bold text-[#990000]"><Landmark aria-hidden="true" className="size-4" /></span>
                <div>
                  <p className="text-[12px] font-semibold text-foreground">{bankName(order.bankShort)}</p>
                  <p className="text-[9px] text-muted-foreground">签单机构简称 · 由跟单人分配于 2026-12-02 15:20</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => toast({ title: `已提醒跟单人 ${order.owner}` })}
                className="inline-flex h-8 items-center gap-1 rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                <MessageSquare aria-hidden="true" className="size-3" />
                联系跟单人
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 border-t border-divider px-4 py-3 sm:grid-cols-3">
              <SalesInfo label="跟单人" value={order.owner} />
              <SalesInfo label="接待人" value={order.receiver || "不指定"} />
              <SalesInfo label="分配状态" value="已分配 · 已签单" />
            </div>
            <p className="border-t border-divider px-4 py-2 text-[9px] text-muted-foreground">
              银行全称、信贷员与内部政策仅内部作业可见；销售端仅展示机构简称。
            </p>
          </section>

          <div className="grid gap-3.5 md:grid-cols-2">
            <section className="rounded-[10px] border border-border bg-card">
              <div className="flex items-center justify-between border-b border-divider px-4 py-3">
                <h2 className="text-[12px] font-semibold text-foreground">审批结果</h2>
                <span className="text-[9px] text-muted-foreground">银行批复 · 只读</span>
              </div>
              <div className="px-4 py-3.5">
                <SalesInfoGrid
                  columns={2}
                  items={[
                    { label: "审批通过日期", value: order.approval.date },
                    { label: "再次确认银行", value: `${bankName(order.bankShort)}` },
                    { label: "实际审批金额", value: `${formatWan(approved)} 万`, accent: true },
                    { label: "放款条件", value: condition },
                    { label: "备注", value: order.approval.note, full: true },
                  ]}
                />
              </div>
            </section>

            <section className="rounded-[10px] border border-border bg-card">
              <div className="flex items-center justify-between border-b border-divider px-4 py-3">
                <h2 className="text-[12px] font-semibold text-foreground">返佣与提成</h2>
                <span className="inline-flex h-[19px] items-center rounded-full bg-[#fdf3df] px-1.5 text-[9px] font-medium text-[#8a5300]">待回款</span>
              </div>
              <div className="px-4 py-3.5">
                <p className="text-[8.5px] text-muted-foreground">预计返佣</p>
                <p className="mt-0.5 text-[20px] font-semibold tracking-[-0.02em] text-primary-text">{formatWan(rebate)} <span className="text-[10px] font-medium">元</span></p>
                <div className="mt-2 space-y-1 text-[9.5px] text-muted-foreground">
                  <p className="flex justify-between"><span>测算口径</span><span className="text-foreground">实际审批 {formatWan(approved)} 万 × 0.10%</span></p>
                  <p className="flex justify-between"><span>结算节点</span><span className="text-foreground">放款后计入 · 归档后结算</span></p>
                  <p className="flex justify-between"><span>财务订单</span><span className="font-mono text-foreground">{financeNo}</span></p>
                </div>
                <p className="mt-2 flex items-start gap-1 border-t border-divider pt-2 text-[8.5px] leading-[1.5] text-muted-foreground">
                  <BadgePercent aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                  业务确认未完成前返佣冻结，最终金额以回款与财务结算为准。
                </p>
              </div>
            </section>
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-3.5">
          <Rail title="当前状态">
            <div className="space-y-2.5">
              <StatusLine label="业务确认" value={CONFIRM_LABELS[status]} tone={CONFIRM_TONES[status]} />
              <StatusLine label="放款" value={disbursementLabel} tone={disbursementLabel === "已放款" ? "green" : "amber"} />
              <StatusLine label="归档" value={status === "confirmed" ? "可归档" : "锁定"} tone={status === "confirmed" ? "green" : "grey"} />
              <StatusLine label="财务结算" value={status === "confirmed" ? "可结算" : "锁定"} tone={status === "confirmed" ? "green" : "grey"} />
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-[7px] bg-secondary px-2.5 py-2 text-[9px] text-muted-foreground">
              <Clock3 aria-hidden="true" className="size-3 shrink-0" />
              {status === "pending" ? "已等待 26 小时，建议今日完成复核。" : "确认结果已同步跟单人与财务。"}
            </div>
            <button
              type="button"
              onClick={() => toast({ title: `已提醒跟单人 ${order.owner}` })}
              className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] border border-border-strong bg-card text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <Phone aria-hidden="true" className="size-3" />
              联系跟单人
            </button>
            <p className="mt-2 text-[8.5px] leading-[1.5] text-muted-foreground">
              销售端不展示机构全称、信贷员与内部政策；如需调整签单机构，请联系跟单人发起改派。
            </p>
          </Rail>

          <Rail title="订单动态">
            <Timeline items={order.timeline.slice(0, 5)} />
          </Rail>

          <Rail title="跟单人">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-foreground">{order.owner.slice(0, 1)}</span>
              <div>
                <p className="text-[11px] font-semibold text-foreground">{order.owner}</p>
                <p className="text-[9px] text-muted-foreground">跟单人 · 工作日 9:00–18:00</p>
              </div>
            </div>
            <p className="mt-2 flex items-center gap-1 text-[9.5px] text-muted-foreground"><Phone aria-hidden="true" className="size-3" />021-6288 3300</p>
          </Rail>

          <div className="rounded-[9px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2.5 text-[9px] leading-[1.55] text-[#8a5300]">
            业务确认会实时写入订单；确认后解锁归档与绩效，驳回将通知跟单人。
          </div>
        </aside>
      </div>

      <SalesReviewDialogs
        order={order}
        approved={approved}
        condition={condition}
        cost={cost}
        confirmOpen={confirmOpen}
        setConfirmOpen={setConfirmOpen}
        rejectOpen={rejectOpen}
        setRejectOpen={setRejectOpen}
        confirm={confirm}
        reject={reject}
        rejectReason={rejectReason}
        setRejectReason={setRejectReason}
        rejectError={rejectError}
        setRejectError={setRejectError}
      />
    </div>
  );
}
