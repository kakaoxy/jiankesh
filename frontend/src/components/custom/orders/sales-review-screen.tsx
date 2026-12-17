"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useToast } from "@/components/custom/toast";
import {
  downPaymentPercent,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  salesPolicyRebate,
  secondaryLoanHint,
} from "@/lib/orders/presentation";
import { SalesReviewDialogs } from "@/components/custom/orders/sales-review-dialogs";
import { SalesSteps } from "@/components/custom/orders/sales-review-parts";
import { OrderLoadState } from "@/components/custom/orders/order-ui";
import { fetchAgents } from "@/lib/api/merchant";
import { businessConfirmRequest } from "@/lib/orders/api";
import { toAgentOption, type AgentOption } from "@/lib/orders/store-options";
import { canPerform } from "@/lib/orders/lifecycle";
import { canAccessBusinessConfirm } from "@/lib/orders/sales-allocation";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { BusinessConfirmStatus } from "@/lib/orders/types";
import { SalesReviewHeader } from "@/components/custom/orders/sales-review-header";
import { SalesReviewConfirmCard } from "@/components/custom/orders/sales-review-confirm-card";
import { SalesReviewInfoSections } from "@/components/custom/orders/sales-review-info-sections";
import { SalesReviewAside } from "@/components/custom/orders/sales-review-aside";


export function SalesReviewScreen({
  orderKey,
  canConfirm: canConfirmPermission = true,
  canUpdate = false,
  currentUserId,
}: {
  orderKey: string;
  canConfirm?: boolean;
  /** 具备 order.case.update 的运营/管理员可代报单人确认；第二销售人默认无此权限。 */
  canUpdate?: boolean;
  currentUserId?: number;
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

  // 033 F7：审批未通过单同样进入业务确认，不再以「未通过」为由拦截本页。
  if (!order.orderNo || order.approvalResult === "pending" || !order.approval) {
    return (
      <div className="rounded-[12px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">业务确认尚未开始</p>
        <p className="mt-1 text-[13px] text-muted-foreground">
          需先完成签单确认并登记贷款合同审批结果后，这里才会显示银行批复信息、成本与销售政策供您确认。
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <Link
            href={`/orders/${order.orderNo ?? order.key}`}
            className="inline-flex text-[13px] font-semibold text-primary-text underline"
          >
            查看订单详情
          </Link>
          <Link href="/sales/orders" className="inline-flex text-[13px] font-semibold text-primary-text underline">
            返回我的订单
          </Link>
        </div>
      </div>
    );
  }

  const status: BusinessConfirmStatus = order.businessConfirm ?? "pending";
  const rejected = order.approvalResult === "rejected";
  const orderId = order.id;
  const canConfirm =
    canAccessBusinessConfirm(order, {
      canConfirm: canConfirmPermission,
      canUpdate,
      currentUserId,
    }) &&
    canPerform(order, "business_confirm");
  // 未通过单按金额 0 口径展示：审批金额/条件一律 0 或 —，备注照常。
  const approved = rejected ? 0 : (order.approvedAmount ?? order.approval.amount);
  const approvalSplit = rejected
    ? { commercial: 0, fund: 0 }
    : resolveSplitAmounts(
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
  const approvedCommercial = rejected
    ? 0
    : (primaryLoanAmount(order.loanMethod, approvalSplit, approved) ?? 0);
  const appliedCommercial = primaryLoanAmount(order.loanMethod, appliedSplit, order.amount) ?? 0;
  const approvalHint = rejected ? "" : secondaryLoanHint(approvalSplit, approved);
  const appliedHint = secondaryLoanHint(appliedSplit, order.amount);
  const condition = rejected ? "—" : (order.approval.condition ?? "—");
  const cost = order.costAmount ?? 0;
  const financeNo = order.financeOrderNo ?? "—";
  const rebate = salesPolicyRebate(order.salesPolicyDetail);
  const policyDetail = order.salesPolicyDetail;
  const signedCommercial = appliedCommercial;
  // 031：计算口径只保留基数/纯公积金提示，政策构成统一用标签展示。
  const policyBase = (() => {
    if (!policyDetail) return "政策待补充";
    if (order.loanMethod === "公积金" || signedCommercial <= 0) return "纯公积金 · 不参与返佣";
    return `签单预估 · 商贷 ${formatWan(signedCommercial)} 万（以放款商贷额结算）`;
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
  // 033 / Q1：未通过单确认后不解锁归档、结算与绩效。
  const financeUnlocked = status === "confirmed" && !rejected;
  const disbursementLabel = rejected
    ? "未放款"
    : order.stage === "disbursed" || order.stage === "done"
      ? "已放款"
      : "放款待登记";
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
      toast({
        title: "业务确认已确认",
        description: rejected
          ? "审批未通过单确认后不解锁归档、结算与绩效；跟单人可重新登记审批，重新登记通过后须重新确认。"
          : "归档、结算与绩效已解锁；订单状态保持已放款/审批通过。",
      });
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
      toast({
        title: "业务确认已驳回",
        description: rejected
          ? "订单不会取消；跟单人可重新登记审批或按流程处理。"
          : "订单不会取消，放款登记不受影响；请跟单人修正后重新提交。",
      });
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
      <SalesReviewHeader
        order={order}
        status={status}
        canConfirm={canConfirm}
        rejected={rejected}
        approvedCommercial={approvedCommercial}
        approvalHint={approvalHint}
        condition={condition}
        cost={cost}
        disbursementLabel={disbursementLabel}
        onOpenConfirm={openConfirm}
      />

      <SalesSteps order={order} status={status} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-3.5">
          <SalesReviewConfirmCard
            order={order}
            status={status}
            canConfirm={canConfirm}
            rejected={rejected}
            approvedCommercial={approvedCommercial}
            appliedCommercial={appliedCommercial}
            approvalHint={approvalHint}
            differenceLabel={differenceLabel}
            condition={condition}
            cost={cost}
            agentLabel={agentLabel}
            agentPhone={agentPhone}
            showAgentEditor={showAgentEditor}
            agents={agents}
            selectedAgentId={selectedAgentId}
            onSelectAgent={selectAgent}
            agentError={agentError}
            agentPlaceholder={agentPlaceholder}
            submitting={submitting}
            agentsStatus={agentsStatus}
            rosterEmptyLabel={rosterEmptyLabel}
            staleAgent={staleAgent}
            onOpenConfirm={openConfirm}
            onOpenReject={() => setRejectOpen(true)}
            onRevoke={revoke}
          />

          <SalesReviewInfoSections
            order={order}
            approval={order.approval}
            appliedCommercial={appliedCommercial}
            appliedHint={appliedHint}
            downPayment={downPayment}
            approvalSplit={approvalSplit}
            approved={approved}
            approvedCommercial={approvedCommercial}
            approvalHint={approvalHint}
            rejected={rejected}
            condition={condition}
            rebate={rebate}
            policyBase={policyBase}
            policyDetail={policyDetail}
            financeNo={financeNo}
          />
        </div>

        <SalesReviewAside
          order={order}
          status={status}
          rejected={rejected}
          canConfirm={canConfirm}
          disbursementLabel={disbursementLabel}
          financeUnlocked={financeUnlocked}
        />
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
