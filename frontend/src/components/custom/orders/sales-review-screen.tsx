"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  BadgePercent,
  CheckCircle2,
  ChevronLeft,
  CircleAlert,
  Clock3,
  Landmark,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { useToast } from "@/components/custom/toast";
import { cn } from "@/lib/utils";
import {
  bankName,
  CONFIRM_LABELS,
  CONFIRM_TONES,
  downPaymentPercent,
  formatMoney,
  formatRate,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  salesPolicyOptionLabel,
  salesPolicyRebate,
  secondaryLoanHint,
} from "@/lib/orders/presentation";
import { SalesReviewDialogs } from "@/components/custom/orders/sales-review-dialogs";
import { AgentField } from "@/components/custom/orders/order-form-fields";
import { SalesPolicySummary } from "@/components/custom/orders/sales-policy-summary";
import { Rail, ReviewItem, SalesInfo, SalesInfoGrid, SalesSteps, StatusLine, Timeline } from "@/components/custom/orders/sales-review-parts";
import { OrderLoadState, Pill } from "@/components/custom/orders/order-ui";
import { fetchAgents } from "@/lib/api/merchant";
import { businessConfirmRequest } from "@/lib/orders/api";
import { toAgentOption, type AgentOption } from "@/lib/orders/store-options";
import { canPerform, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { BusinessConfirmStatus } from "@/lib/orders/types";


export function SalesReviewScreen({
  orderKey,
  canConfirm: canConfirmPermission = true,
}: {
  orderKey: string;
  canConfirm?: boolean;
}) {
  const { status: loadStatus, order, error, refresh } = useOrderDetail(orderKey);
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState("");
  const [agentDraft, setAgentDraft] = useState<{ key: string; agentId: number | null } | null>(null);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [agentsStatus, setAgentsStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [agentError, setAgentError] = useState("");

  useEffect(() => {
    const storeId = order?.storeId;
    let active = true;
    async function loadAgents() {
      // 先让出一次微任务，避免在 effect 体内同步 setState 触发级联渲染。
      await Promise.resolve();
      if (!active) return;
      setAgentsStatus("loading");
      try {
        // 存量订单可能没有门店（023 之前签单）：此时不按门店过滤，否则名册为空会卡死业务确认。
        // 后端对无门店订单只校验经纪人启用，不校验门店归属。
        const data = await fetchAgents({ store_id: storeId, status: "active", page_size: 100 });
        if (!active) return;
        setAgents(data.items.map(toAgentOption));
        setAgentsStatus("ready");
        setAgentError("");
      } catch {
        if (!active) return;
        setAgents([]);
        setAgentsStatus("error");
      }
    }
    void loadAgents();
    return () => {
      active = false;
    };
  }, [order?.storeId]);

  if (loadStatus !== "ready" || !order) {
    return (
      <OrderLoadState
        status={loadStatus === "ready" ? "not_found" : loadStatus}
        error={error}
        onRetry={() => void refresh()}
        backHref="/sales/orders"
        backLabel="返回我的订单"
        loadingLabel="正在加载业务确认信息…"
      />
    );
  }

  if (!order.orderNo || order.approvalResult !== "approved" || !order.approval) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">业务确认尚未开始</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {order.approvalResult === "rejected"
            ? "当前审批结果为未通过，需跟单人重新登记为审批通过后才能复核业务确认。"
            : "贷款合同审批通过后，这里会显示银行批复金额、放款条件、成本与销售政策，供您确认。"}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <Link
            href={`/orders/${order.orderNo ?? order.key}`}
            className="inline-flex text-[11px] font-semibold text-primary-text underline"
          >
            查看订单详情
          </Link>
          <Link href="/sales/orders" className="inline-flex text-[11px] font-semibold text-primary-text underline">
            返回我的订单
          </Link>
        </div>
      </div>
    );
  }

  const status: BusinessConfirmStatus = order.businessConfirm ?? "pending";
  const orderId = order.id;
  const canConfirm = canConfirmPermission && canPerform(order, "business_confirm");
  const approved = order.approvedAmount ?? order.approval.amount;
  const approvalSplit = resolveSplitAmounts(
    order.loanMethod,
    approved,
    order.approvalCommercialAmount,
    order.approvalFundAmount,
  );
  const appliedSplit = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  const approvedCommercial = primaryLoanAmount(order.loanMethod, approvalSplit, approved) ?? 0;
  const appliedCommercial = primaryLoanAmount(order.loanMethod, appliedSplit, order.amount) ?? 0;
  const approvalHint = secondaryLoanHint(approvalSplit, approved);
  const appliedHint = secondaryLoanHint(appliedSplit, order.amount);
  const condition = order.approval.condition ?? "—";
  const cost = order.costAmount ?? 0;
  const financeNo = order.financeOrderNo ?? "—";
  const rebate = salesPolicyRebate(order.salesPolicyDetail);
  const policyDetail = order.salesPolicyDetail;
  const signedCommercial = appliedCommercial;
  const policyBasis = (() => {
    if (!policyDetail) return "政策待补充";
    if (order.loanMethod === "公积金" || signedCommercial <= 0) return "纯公积金 · 不参与返佣";
    const parts = [`商贷 ${formatWan(signedCommercial)} 万 × ${formatRate(policyDetail.rate)}`];
    if (policyDetail.pubSubsidy && policyDetail.pubSubsidyRate !== null) {
      parts.push(`对公补贴 ${formatRate(policyDetail.pubSubsidyRate)}`);
    }
    if (policyDetail.stageMode !== null) {
      parts.push(`阶段 ${salesPolicyOptionLabel(policyDetail.stageMode, policyDetail.stageValue)}`);
    }
    if (policyDetail.specialMode !== null) {
      parts.push(`特别 ${salesPolicyOptionLabel(policyDetail.specialMode, policyDetail.specialValue)}`);
    }
    return `签单锁定 · ${parts.join(" + ")}`;
  })();
  const draftAgentId = agentDraft?.key === order.key ? agentDraft.agentId : (order.agentId ?? null);
  const selectedAgentId =
    agentsStatus === "ready" && draftAgentId !== null && !agents.some((agent) => agent.id === draftAgentId)
      ? null
      : draftAgentId;
  const staleAgent = agentsStatus === "ready" && draftAgentId !== null && selectedAgentId === null;
  const selectedAgent = agents.find((agent) => agent.id === selectedAgentId) ?? null;
  const agentName = selectedAgent?.name ?? (selectedAgentId !== null ? order.agentName : undefined);
  const agentPhone = selectedAgent?.phone ?? (selectedAgentId !== null ? order.contactPhone : undefined);
  const agentLabel = agentName || "待补充";
  const canEditAgent = status === "pending" && canConfirm;
  const showAgentEditor = canEditAgent && agentsStatus === "ready" && agents.length > 0;
  // 存量订单可能没有门店，此时名册不按门店过滤，提示文案也不再声称是“该门店”。
  const rosterEmptyLabel = order.storeId ? "该门店暂无启用经纪人" : "暂无可选经纪人";
  const agentPlaceholder =
    agentsStatus === "loading"
      ? "正在加载经纪人…"
      : agents.length === 0
        ? rosterEmptyLabel
        : "请选择对接经纪人";
  const difference = appliedCommercial - approvedCommercial;
  const differenceLabel = difference === 0 ? "0" : difference > 0 ? `-${formatWan(difference)}` : `+${formatWan(-difference)}`;
  const downPayment = downPaymentPercent(order.contractAmount, order.amount);
  const disbursementLabel = order.stage === "disbursed" || order.stage === "done" ? "已放款" : "放款待登记";
  const currentOrderKey = order.key;

  function selectAgent(next: number | null) {
    setAgentDraft({ key: currentOrderKey, agentId: next });
    setAgentError("");
  }

  function openConfirm() {
    if (!selectedAgentId) {
      setAgentError(
        agentsStatus === "loading"
          ? "经纪人名册加载中，请稍候"
          : agentsStatus === "error"
            ? "经纪人名册加载失败，请刷新后重试"
            : agents.length === 0
              ? `${rosterEmptyLabel}，请先在「经纪人名册」添加`
              : "请选择对接经纪人",
      );
      window.setTimeout(() => document.getElementById("business-confirm-agent")?.focus(), 0);
      return;
    }
    setAgentError("");
    setConfirmOpen(true);
  }

  async function confirm() {
    if (!selectedAgentId) {
      setAgentError("请选择对接经纪人");
      return;
    }
    const result = await run(() =>
      orderId
        ? businessConfirmRequest(orderId, { result: "confirmed", agent_id: selectedAgentId })
        : Promise.reject(new Error("订单缺少内部编号，请刷新后重试。")),
    );
    if (result.ok) {
      setConfirmOpen(false);
      await refresh();
      setAgentDraft(null);
      setAgentError("");
      toast({ title: "业务确认已确认", description: "归档、结算与绩效已解锁；订单状态保持已放款/审批通过。" });
      return;
    }
    if (result.reason === "busy") return;
    const agentFieldError = result.fieldErrors?.agent_id;
    if (agentFieldError) {
      setConfirmOpen(false);
      setAgentError(agentFieldError);
      window.setTimeout(() => document.getElementById("business-confirm-agent")?.focus(), 0);
    }
  }

  async function reject() {
    if (!rejectReason.trim()) {
      setRejectError("请填写驳回原因");
      return;
    }
    const result = await run(() =>
      orderId
        ? businessConfirmRequest(orderId, { result: "rejected", reason: rejectReason.trim() })
        : Promise.reject(new Error("订单缺少内部编号，请刷新后重试。")),
    );
    if (result.ok) {
      setRejectOpen(false);
      setRejectError("");
      setAgentDraft(null);
      setAgentError("");
      await refresh();
      toast({ title: "业务确认已驳回", description: "订单不会取消，放款登记不受影响；请跟单人修正后重新提交。" });
      return;
    }
    if (result.reason === "busy") return;
    const reasonError = result.fieldErrors?.reason;
    if (reasonError) setRejectError(reasonError);
  }

  async function revoke() {
    const result = await run(() =>
      orderId
        ? businessConfirmRequest(orderId, { result: "pending" })
        : Promise.reject(new Error("订单缺少内部编号，请刷新后重试。")),
    );
    if (result.ok) {
      setAgentDraft(null);
      setAgentError("");
      await refresh();
      toast({ title: "已撤销驳回", description: "业务确认回到待复核状态。" });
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
              <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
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
              审批商贷{" "}
              <strong className="font-semibold text-foreground">
                {formatWan(approvedCommercial)} 万
              </strong>
              {approvalHint ? `（${approvalHint}）` : ""} · {condition} · 成本{" "}
              <strong className="font-semibold text-foreground">{formatWan(cost)} 元</strong>。请确认银行批复口径、成本与对接经纪人，确认后归档、结算与绩效解锁。
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
              <span>{order.clientName}</span>
              <span aria-hidden="true">·</span>
              <span>{bankName(order.bankShort)}</span>
              <span aria-hidden="true">·</span>
              <span>签单 {order.signDate ?? "未登记"}</span>
              <span aria-hidden="true">·</span>
              <span>跟单 {order.owner || "未分配"}</span>
              <span aria-hidden="true">·</span>
              <span>{disbursementLabel}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {status === "pending" && canConfirm ? (
              <ActionButton onClick={openConfirm}>确认无误</ActionButton>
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
                      ? `待 ${order.sales} 复核实际审批金额、放款条件、成本与对接经纪人`
                      : status === "confirmed"
                        ? `已于 ${order.businessConfirmedAt ?? "—"} 确认 · 归档、结算与绩效已解锁`
                        : "已驳回 · 等待跟单人修正后重新提交"}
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
                <ReviewItem
                  label="实际审批商贷"
                  value={`${formatWan(approvedCommercial)} 万`}
                  hint={`${approvalHint} · 申请商贷 ${formatWan(appliedCommercial)} 万 · 商贷差额 ${differenceLabel} 万`}
                />
                <ReviewItem label="放款条件" value={condition} hint={condition === "收件收据放款" ? "放款前需补齐收件收据" : "放款前需取得新产证"} />
                <ReviewItem label="成本金额" value={`${formatWan(cost)} 元`} hint={order.costNote || "以实际发生为准"} />
              </div>
              <div className="mt-3 rounded-[7px] border border-border bg-[#fbf9f7] px-3 py-2.5">
                {showAgentEditor ? (
                  <AgentField
                    id="business-confirm-agent"
                    required
                    agents={agents}
                    value={selectedAgentId}
                    onChange={selectAgent}
                    error={agentError}
                    placeholder={agentPlaceholder}
                    description="业务确认必填 · 签单确认未填时在此补充，确认后锁定"
                    disabled={submitting}
                  />
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[9px] text-muted-foreground">对接经纪人</p>
                      <p className="mt-0.5 text-[12px] font-semibold text-foreground">{agentLabel}</p>
                    </div>
                    <p className="text-[8.5px] text-muted-foreground">
                      {agentPhone ||
                        (agentsStatus === "loading"
                          ? "经纪人名册加载中…"
                          : agentsStatus === "error"
                            ? "经纪人名册加载失败"
                            : status === "confirmed"
                              ? "已随业务确认锁定"
                              : status === "rejected"
                                ? "撤销驳回后可补充"
                                : agents.length === 0
                                  ? rosterEmptyLabel
                                  : "业务确认必填")}
                    </p>
                  </div>
                )}
                {/* 选择器收起（无门店/无名册/名册加载失败）时，openConfirm 的拦截原因必须在这里可见。 */}
                {agentError && !showAgentEditor ? (
                  <p className="mt-1 text-[10px] text-destructive" role="alert">
                    {agentError}
                  </p>
                ) : null}
                {staleAgent ? (
                  <p className="mt-1 text-[10px] text-destructive">原对接经纪人已停用或不在本门店，请重新选择。</p>
                ) : null}
                {agentsStatus === "error" && !agentError ? (
                  <p className="mt-1 text-[10px] text-destructive">经纪人名册加载失败，请刷新页面重试。</p>
                ) : null}
                {agentsStatus === "ready" && agents.length === 0 && !agentError ? (
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {rosterEmptyLabel}，请先在「经纪人名册」添加。
                  </p>
                ) : null}
              </div>
              <SalesPolicySummary className="mt-3" detail={order.salesPolicyDetail} fallback={order.salesPolicy} />
              {status === "rejected" ? (
                <div className="mt-3 rounded-[7px] border border-primary-border bg-[#fff9f8] px-3 py-2 text-[9.5px] leading-[1.55] text-[#990000]">
                  已驳回：请跟单人核对银行批复金额、放款条件与成本后重新提交。
                </div>
              ) : null}
              <p className="mt-3 border-t border-divider-users pt-2.5 text-[9px] leading-[1.6] text-muted-foreground">
                确认后实际审批金额、放款条件、成本金额与对接经纪人锁定，订单进入可归档、结算与绩效计算；驳回需说明原因，订单不会取消，放款登记不受影响。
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
                <span>实际审批商贷 {formatWan(approvedCommercial)} 万</span>
                <span>·</span>
                <span>成本 {formatWan(cost)} 元</span>
                <span>·</span>
                <span>对接人 {agentLabel}</span>
                {order.salesPolicyDetail ? (
                  <>
                    <span>·</span>
                    <span>政策 {formatMoney(order.salesPolicyDetail.amount)} 元</span>
                  </>
                ) : null}
              </p>
              <div className="flex gap-2">
                {status === "pending" && canConfirm ? (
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
                      onClick={openConfirm}
                      className="inline-flex h-[30px] items-center rounded-[6px] bg-primary px-2.5 text-[10px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                    >
                      确认无误
                    </button>
                  </>
                ) : status === "rejected" && canConfirm ? (
                  <button
                    type="button"
                    onClick={() => void revoke()}
                    disabled={submitting}
                    className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {submitting ? "撤销中…" : "撤销驳回"}
                  </button>
                ) : status === "rejected" ? (
                  <span className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-muted-foreground">
                    已驳回 · 等待跟单人修正
                  </span>
                ) : status === "confirmed" ? (
                  <span className="inline-flex h-[30px] items-center gap-1 rounded-[6px] bg-[#e7f8ec] px-2.5 text-[10px] font-semibold text-[#016630]">
                    <CheckCircle2 aria-hidden="true" className="size-3" />
                    已确认 · {order.stage === "done" ? "已完结" : order.stage === "disbursed" ? "已放款" : "待放款"}
                  </span>
                ) : (
                  // 无 order.appointment.update 的只读角色：待确认不得渲染成「已确认」。
                  <span className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-muted-foreground">
                    待确认 · 无确认权限
                  </span>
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
                  { label: "签单日期", value: order.signDate || "未登记" },
                  { label: "签单门店", value: order.store },
                  { label: "销售人", value: order.sales },
                  { label: "贷款方式", value: order.loanMethod ? `${order.loanMethod} · ${order.loanCount ?? "—"}` : "—" },
                  {
                    label: "申请商贷",
                    value: `${formatWan(appliedCommercial)} 万`,
                    hint: appliedHint || undefined,
                  },
                  { label: "合同价", value: `${formatWan(order.contractAmount)} 万`, muted: true },
                  {
                    label: "首付",
                    value: `${formatWan(order.contractAmount - order.amount)} 万 · ${downPayment === null ? "—" : `${downPayment.toFixed(1)}%`}`,
                    hint: "按合计贷款测算",
                    muted: true,
                  },
                  { label: "当前状态", value: phaseLabel(order) },
                  { label: "物业地址", value: order.propertyAddress ?? "未提供", full: true },
                  { label: "签单地址", value: order.address ?? "未提供", full: true },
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
                  <p className="text-[9px] text-muted-foreground">签单机构简称 · 由跟单人分配</p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 border-t border-divider px-4 py-3 sm:grid-cols-3">
              <SalesInfo label="跟单人" value={order.owner || "未分配"} />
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
                    { label: "再次确认银行", value: order.approval.bank || "—" },
                    {
                      label: "实际审批商贷",
                      value: `${formatWan(approvedCommercial)} 万`,
                      accent: true,
                      hint: approvalHint || undefined,
                    },
                    {
                      label: "实际审批公积金",
                      value:
                        approvalSplit.fund === undefined
                          ? "—"
                          : `${formatWan(approvalSplit.fund)} 万`,
                      muted: true,
                    },
                    { label: "实际审批总额", value: `${formatWan(approved)} 万`, muted: true },
                    { label: "放款条件", value: condition },
                    { label: "备注", value: order.approval.note || "—", full: true },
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
                <p className="mt-0.5 text-[20px] font-semibold tracking-[-0.02em] text-primary-text">
                  {rebate === null ? "—" : <>{formatMoney(rebate)} <span className="text-[10px] font-medium">元</span></>}
                </p>
                <div className="mt-2 space-y-1 text-[9.5px] text-muted-foreground">
                  <p className="flex justify-between gap-3"><span className="shrink-0">计算口径</span><span className="text-right text-foreground">{policyBasis}</span></p>
                  <p className="flex justify-between"><span>结算节点</span><span className="text-foreground">放款后计入 · 归档后结算</span></p>
                  <p className="flex justify-between"><span>财务订单</span><span className="font-mono text-foreground">{financeNo}</span></p>
                </div>
                <p className="mt-2 flex items-start gap-1 border-t border-divider pt-2 text-[8.5px] leading-[1.5] text-muted-foreground">
                  <BadgePercent aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                  按签单确认锁定的销售政策合计计算；业务确认未完成前返佣冻结，最终金额以回款与财务结算为准。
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
              <StatusLine label="归档" value={order.stage === "done" ? "已归档" : status === "confirmed" ? "可归档" : "锁定"} tone={status === "confirmed" ? "green" : "grey"} />
              <StatusLine label="财务结算" value={status === "confirmed" ? "可结算" : "锁定"} tone={status === "confirmed" ? "green" : "grey"} />
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-[7px] bg-secondary px-2.5 py-2 text-[9px] text-muted-foreground">
              <Clock3 aria-hidden="true" className="size-3 shrink-0" />
              {status === "pending" ? "待您复核实际审批金额、放款条件、成本与对接经纪人。" : "确认结果已同步跟单人与财务。"}
            </div>
            <p className="mt-2 text-[8.5px] leading-[1.5] text-muted-foreground">
              销售端不展示机构全称、信贷员与内部政策；如需调整签单机构，请联系跟单人发起改派。
            </p>
          </Rail>

          <Rail title="订单动态">
            <Timeline items={order.timeline} />
          </Rail>

          <Rail title="跟单人">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-foreground">{(order.owner || "未")[0]}</span>
              <div>
                <p className="text-[11px] font-semibold text-foreground">{order.owner || "未分配"}</p>
                <p className="text-[9px] text-muted-foreground">跟单人</p>
              </div>
            </div>
          </Rail>

          <div className="rounded-[9px] border border-[#f5d9a8] bg-[#fffaf0] px-3 py-2.5 text-[9px] leading-[1.55] text-[#8a5300]">
            业务确认会实时写入订单；确认后解锁归档与绩效，驳回后由跟单人修正。
          </div>
        </aside>
      </div>

      <SalesReviewDialogs
        order={order}
        approved={approved}
        condition={condition}
        cost={cost}
        agentLabel={agentLabel}
        agentPhone={agentPhone}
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
        submitting={submitting}
        submitError={submitError}
      />
    </div>
  );
}
