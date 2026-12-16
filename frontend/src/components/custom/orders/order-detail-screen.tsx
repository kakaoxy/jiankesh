"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, ArrowUpRight, Copy, Lock } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { BranchCombobox, type BranchOption } from "@/components/custom/orders/branch-combobox";
import { OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { SalesPolicySummary } from "@/components/custom/orders/sales-policy-summary";
import { SalesPolicyTags } from "@/components/custom/orders/sales-policy-tags";
import { SalesAllocationCard } from "@/components/custom/orders/sales-allocation-card";
import { TransferMaintenanceEntry } from "@/components/custom/orders/transfer-maintenance-entry";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
  KV,
  OrderLoadState,
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  RailCard,
  SectionTitle,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import {
  bankBranchLabel,
  bankName,
  downPaymentPercent,
  formatMoney,
  formatWan,
  primaryLoanAmount,
  resolveSplitAmounts,
  salesPolicyRebate,
  secondaryLoanHint,
} from "@/lib/orders/presentation";
import { hasPendingReassignment, canPerform, orderPhase, phaseHint, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { canAccessBusinessConfirm } from "@/lib/orders/sales-allocation";
import { cancelOrder, completeOrder, requestReassignmentRequest, reviewReassignmentRequest } from "@/lib/orders/api";
import { fetchRoster, type BankRosterItem } from "@/lib/api/banks";
import { fetchLoanOfficers, type LoanOfficerResponse } from "@/lib/api/loan-officers";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { Order } from "@/lib/orders/types";
import { cn } from "@/lib/utils";
import type { StepperStep } from "@/components/custom/orders/order-ui";

export function OrderDetailScreen({
  orderKey,
  canUpdate = true,
  canDispatch = false,
  canSalesConfirm = false,
  canEditSalesAllocation = false,
  currentUserId,
}: {
  orderKey: string;
  canUpdate?: boolean;
  canDispatch?: boolean;
  canSalesConfirm?: boolean;
  canEditSalesAllocation?: boolean;
  currentUserId?: number;
}) {
  const { status, order, error, refreshing, refresh } = useOrderDetail(orderKey);
  const { toast } = useToast();
  const [reassignOpen, setReassignOpen] = useState(false);
  const [branches, setBranches] = useState<BankRosterItem[]>([]);
  const [officers, setOfficers] = useState<LoanOfficerResponse[]>([]);
  const [targetBranch, setTargetBranch] = useState("");
  const [targetOfficer, setTargetOfficer] = useState("");
  const [reason, setReason] = useState("");
  const [reassigning, setReassigning] = useState(false);
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [completeOpen, setCompleteOpen] = useState(false);
  const cancelSubmission = useSubmission();
  const completeSubmission = useSubmission();

  if (status !== "ready" || !order || order.id === undefined) {
    return (
      <OrderLoadState
        status={status === "ready" ? "not_found" : status}
        error={error}
        onRetry={() => void refresh()}
        backHref="/orders"
      />
    );
  }

  const currentOrderId = order.id;
  const orderNo = order.orderNo ?? order.key;
  // 改派机构来自 roster；映射成组合框字段，支持按银行简称/支行/全称/区域模糊筛选。
  const reassignBranchOptions: BranchOption[] = branches.map((item) => ({
    id: String(item.branch_id),
    shortName: item.bank_short_name || item.bank_name,
    branch: item.branch_name,
    fullName: item.full_name,
    region: [item.city, item.district].filter(Boolean).join(" · ") || "未填写",
  }));
  const approved = order.approvedAmount ?? order.approval?.amount ?? order.amount;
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
  const disbursementTotal = order.disbursement?.amount;
  const disbursementSplit = resolveSplitAmounts(
    order.loanMethod,
    disbursementTotal,
    order.disbursementCommercialAmount,
    order.disbursementFundAmount,
  );
  const appliedCommercial = primaryLoanAmount(order.loanMethod, appliedSplit, order.amount);
  const approvedCommercial = primaryLoanAmount(order.loanMethod, approvalSplit, approved);
  const disbursedCommercial = primaryLoanAmount(
    order.loanMethod,
    disbursementSplit,
    disbursementTotal,
  );
  const appliedHint = secondaryLoanHint(appliedSplit, order.amount);
  const approvedHint = secondaryLoanHint(approvalSplit, approved);
  const disbursedHint = secondaryLoanHint(disbursementSplit, disbursementTotal);
  const downPayment = downPaymentPercent(order.contractAmount, order.amount);
  const financeNo = order.financeOrderNo ?? "—";
  const rebate = salesPolicyRebate(order.salesPolicyDetail);
  const confirmStatus = order.businessConfirm ?? "pending";
  const approvalPassed = order.approvalResult === "approved";
  const approvalRejected = order.approvalResult === "rejected";
  const rejectedConfirmStatus = order.businessConfirm ?? "pending";
  const approvalSummary = approvalPassed
    ? `审批商贷 ${formatWan(approvedCommercial)} 万`
    : approvalRejected
      ? rejectedConfirmStatus === "confirmed"
        ? "审批未通过 · 已确认"
        : rejectedConfirmStatus === "rejected"
          ? "审批未通过 · 已驳回"
          : "审批未通过 · 待确认"
      : "审批待登记";
  const reassignmentPending = hasPendingReassignment(order);
  const canSign = canUpdate && canPerform(order, "sign");
  const canDispatchOrder = canDispatch && canPerform(order, "dispatch");
  const canRegisterApproval = canPerform(order, "register_approval");
  const canDisburse = canPerform(order, "disburse");
  const canRequestReassign = canUpdate && canPerform(order, "request_reassignment");
  const canReviewReassign = canDispatch && canPerform(order, "review_reassignment");
  const canBusinessConfirm =
    canAccessBusinessConfirm(order, {
      canConfirm: canSalesConfirm,
      canUpdate,
      currentUserId,
    }) &&
    canPerform(order, "business_confirm");
  const canCancel = canPerform(order, "cancel");
  const canComplete = canPerform(order, "complete");
  const approvalActionLabel = approvalRejected ? "重新登记审批" : "登记审批";

  async function openReassign() {
    setReassignOpen(true);
    try {
      const [roster, list] = await Promise.all([
        fetchRoster(),
        fetchLoanOfficers({ status: "active", page_size: 100 }),
      ]);
      setBranches(roster.items.filter((item) => item.status === "active"));
      setOfficers(list.items);
    } catch {
      toast({ title: "机构或信贷员加载失败", variant: "error" });
    }
  }

  async function reviewReassign(id: number, approve: boolean) {
    setReviewingId(id);
    try {
      await reviewReassignmentRequest(currentOrderId, id, approve, approve ? "同意改派" : "不同意改派");
      await refresh();
      toast({ title: approve ? "改派已通过，请重新签单确认" : "改派已驳回" });
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "改派审批失败", variant: "error" });
    } finally {
      setReviewingId(null);
    }
  }

  async function submitReassign() {
    if (!targetBranch || !targetOfficer || reason.trim().length < 2) {
      toast({ title: "请选择新机构、新信贷员，并填写至少 2 个字的原因", variant: "error" });
      return;
    }
    setReassigning(true);
    try {
      await requestReassignmentRequest(currentOrderId, {
        to_branch_id: Number(targetBranch),
        to_officer_id: Number(targetOfficer),
        reason: reason.trim(),
      });
      await refresh();
      setReassignOpen(false);
      setTargetBranch("");
      setTargetOfficer("");
      setReason("");
      toast({ title: "改派申请已提交，等待跟单主管审批" });
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "改派申请提交失败", variant: "error" });
    } finally {
      setReassigning(false);
    }
  }

  async function submitCancel() {
    const trimmed = cancelReason.trim();
    if (trimmed.length < 2) {
      toast({ title: "请填写至少 2 个字的取消原因", variant: "error" });
      return;
    }
    const result = await cancelSubmission.run(() => cancelOrder(currentOrderId, trimmed));
    if (!result.ok) {
      if (result.reason === "busy") return;
      toast({ title: result.message, variant: "error" });
      return;
    }
    await refresh();
    setCancelOpen(false);
    setCancelReason("");
    toast({ title: "订单已取消" });
  }

  async function submitComplete() {
    const result = await completeSubmission.run(() => completeOrder(currentOrderId));
    if (!result.ok) {
      if (result.reason === "busy") return;
      toast({ title: result.message, variant: "error" });
      return;
    }
    await refresh();
    setCompleteOpen(false);
    toast({ title: "订单已完结" });
  }

  async function copyOrderNo() {
    try {
      await navigator.clipboard.writeText(orderNo);
      toast({ title: `订单编号 ${orderNo} 已复制` });
    } catch {
      toast({ title: `订单编号：${orderNo}`, description: "当前浏览器不允许自动复制，请手动选择。" });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="ORDER DETAIL · 订单详情"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[24px]">{orderNo}</span>
            <button
              type="button"
              onClick={copyOrderNo}
              aria-label="复制订单编号"
              className="flex size-7 items-center justify-center rounded-[6px] border border-border bg-card text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <Copy aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        }
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            {confirmStatus === "confirmed" ? <Pill tone="green">业务确认已确认</Pill> : null}
            {refreshing ? <Pill tone="grey">同步中…</Pill> : null}
          </>
        }
        description={
          <>
            {phaseHint(order)} · {order.clientName}
            {order.propertyAddress ? <> · 物业 {order.propertyAddress}</> : null} ·{" "}
            {order.bankFull || bankBranchLabel(order.bankShort, order.branch)} · 申请商贷{" "}
            <strong className="font-semibold text-foreground">
              {formatWan(appliedCommercial)} 万
            </strong>
            {appliedHint ? <> · {appliedHint}</> : null} · {approvalSummary}
          </>
        }
        meta={
          <>
            <span>跟单 {order.owner || "未分配"}</span>
            <span aria-hidden="true">·</span>
            <span>签单 {order.signDate || "未登记"}</span>
            <span aria-hidden="true">·</span>
            <span>放款条件 {order.approval?.condition ?? "—"}</span>
            <span aria-hidden="true">·</span>
            <span>财务单 {financeNo}</span>
          </>
        }
        actions={
          <>
            {canDispatchOrder ? (
              <Link
                href={`/dispatch/${order.appointmentNo ?? order.key}`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                派单
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            ) : null}
            {canSign ? (
              <Link
                href={`/orders/${order.key}/sign-confirm`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                签单确认
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            ) : null}
            {canCancel && canUpdate ? (
              <ActionButton variant="secondary" size="sm" onClick={() => setCancelOpen(true)}>
                取消订单
              </ActionButton>
            ) : null}
            {canRequestReassign ? (
              <ActionButton variant="secondary" size="sm" onClick={() => void openReassign()}>
                申请改派
              </ActionButton>
            ) : null}
            {canRegisterApproval && canUpdate ? (
              <Link
                href={`/orders/${order.key}/approval`}
                className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                {approvalActionLabel}
              </Link>
            ) : null}
            {canDisburse && canUpdate ? (
              <Link
                href={`/orders/${order.key}/disbursement`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                登记放款
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            ) : null}
          </>
        }
        back={{ href: "/orders", label: "返回名册" }}
      />

      {order.stage === "cancelled" ? (
        <div className="mb-4 rounded-[8px] border border-border bg-secondary px-[14px] py-3">
          <p className="text-[13px] font-semibold text-foreground">订单已取消</p>
          <p className="mt-1 text-[12px] leading-[1.6] text-muted-foreground">
            取消原因：{order.cancelReason || "未填写"} · 取消时间：{order.cancelledAt || "未记录"}
          </p>
        </div>
      ) : null}

      <OrderStepper steps={detailSteps(order)} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {approvalPassed || approvalRejected ? (
            <BusinessConfirmCard order={order} approved={approved} canBusinessConfirm={canBusinessConfirm} />
          ) : null}

          {order.orderNo ? (
            <SalesAllocationCard
              order={order}
              canManage={canEditSalesAllocation}
              currentUserId={currentUserId}
              onUpdated={refresh}
            />
          ) : null}

          <OrderPanel>
            <div className="flex flex-col gap-3">
              <SectionTitle index={1} title="案件进度" hint="贷款合同审批与放款" />
              {order.approval ? (
                <div className="flex flex-col gap-2.5">
                  {approvalRejected ? (
                    <WarningBanner>
                      审批未通过；补充材料后可重新登记审批，驳回不会自动取消订单，也不阻塞后续纠错。
                    </WarningBanner>
                  ) : null}
                  <dl className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                    <KV label={approvalPassed ? "审批通过日期" : "审批未通过日期"}>{order.approval.date}</KV>
                    <KV label="审批结果">
                      {approvalPassed ? (
                        <span className="text-pill-green-ink">通过</span>
                      ) : (
                        <span className="text-primary-text">未通过</span>
                      )}
                    </KV>
                    <KV label="再次确认银行">{order.approval.bank || "—"}</KV>
                    <KV label="实际审批商贷">
                      {approvalPassed ? (
                        <>
                          {formatWan(approvedCommercial)} 万
                          {approvedHint ? (
                            <span className="block text-[12px] font-normal text-muted-foreground">
                              {approvedHint}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </KV>
                    <KV label="放款条件">{approvalPassed ? (order.approval.condition ?? "—") : "—"}</KV>
                    {order.disbursement ? <KV label="放款日期">{order.disbursement.date}</KV> : null}
                    {order.disbursement ? (
                      <KV label="放款商贷">
                        {formatWan(disbursedCommercial)} 万
                        {disbursedHint ? (
                          <span className="block text-[12px] font-normal text-muted-foreground">
                            {disbursedHint}
                          </span>
                        ) : null}
                      </KV>
                    ) : null}
                    <div className="sm:col-span-2">
                      <KV label="备注">{order.approval.note || "—"}</KV>
                    </div>
                  </dl>
                </div>
              ) : (
                <p className="rounded-[8px] border border-dashed border-border py-6 text-center text-[12px] text-muted-foreground">
                  尚未登记审批结果；签单确认后由跟单人登记。
                </p>
              )}
              <TransferMaintenanceEntry order={order} canUpdate={canUpdate} onRefresh={refresh} />
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={2} title="签单信息" hint="订单成立时锁定" />
              <InfoGrid
                columns={3}
                items={[
                  {
                    label: "物业地址",
                    value: order.propertyAddress ?? "—",
                    hint: order.orderNo ? undefined : "签单确认时必填",
                    full: true,
                  },
                  { label: "签单日期", value: order.signDate || "未登记" },
                  { label: "签单地址", value: order.address ?? "—" },
                  { label: "签单门店", value: order.store || "—" },
                  { label: "销售人", value: order.sales },
                  { label: "对接经纪人", value: order.agentName || "—" },
                  { label: "对接人电话", value: order.contactPhone || "—" },
                  { label: "贷款方式 · 套数", value: order.loanMethod ? `${order.loanMethod} · ${order.loanCount ?? "—"}` : "—" },
                  {
                    label: "申请商贷",
                    value: `${formatWan(appliedCommercial)} 万`,
                    hint: appliedHint || undefined,
                  },
                  { label: "合同价", value: `${formatWan(order.contractAmount)} 万`, muted: true },
                  {
                    label: "首付比例",
                    value: downPayment === null ? "—" : `${Math.round(downPayment)}%`,
                    hint: "按合计贷款测算",
                    muted: true,
                  },
                  { label: "订单编号", value: <span className="font-mono">{orderNo}</span> },
                ]}
              />
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={3} title="签单机构" hint={order.orderNo ? "派单结果 · 已签单" : "派单结果"} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-[8px] bg-primary-soft text-[12px] font-semibold text-primary-text">
                    {order.bankShort || "—"}
                  </span>
                  <div>
                    <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                      {bankBranchLabel(order.bankShort, order.branch)}
                      {order.bankFull ? <Pill tone="green">已分配</Pill> : <Pill tone="grey">未分配</Pill>}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      {order.bankFull || (order.stage === "cancelled" ? "尚未派单" : "机构信息待补充")}
                    </p>
                  </div>
                </div>
                {canRequestReassign ? (
                  <button
                    type="button"
                    onClick={() => void openReassign()}
                    className="inline-flex h-8 items-center rounded-[6px] border border-border-strong px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                  >
                    申请改派
                  </button>
                ) : null}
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
              {reassignmentPending ? (
                <div className="flex flex-col gap-2">
                  {(order.reassignments ?? [])
                    .filter((item) => item.status === "pending")
                    .map((item) => (
                      <div key={item.id} className="rounded-[8px] border border-primary-border bg-primary-soft p-3">
                        <p className="text-[12px] font-semibold text-primary-text">
                          待审批改派：{item.fromBranchName} → {item.toBranchName} · {item.toOfficerName}
                        </p>
                        <p className="mt-1 text-[12px] leading-[1.5] text-muted-foreground">
                          申请人 {item.requestedByName}；原因：{item.reason}
                        </p>
                        {canReviewReassign ? (
                          <div className="mt-2 flex gap-2">
                            <ActionButton
                              disabled={reviewingId !== null}
                              onClick={() => void reviewReassign(item.id, true)}
                            >
                              通过改派
                            </ActionButton>
                            <ActionButton
                              variant="secondary"
                              disabled={reviewingId !== null}
                              onClick={() => void reviewReassign(item.id, false)}
                            >
                              驳回
                            </ActionButton>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  <p className="text-[12px] leading-[1.55] text-muted-foreground">
                    改派审批中：放款登记与再次申请改派暂不可用，审批通过后需按新机构重新签单确认。
                  </p>
                </div>
              ) : null}
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={4} title="政策与成本" hint="销售利益分配口径" />
              <div className="rounded-[8px] border border-divider-users bg-surface-raised px-3 py-2.5">
                <SalesPolicyTags
                  detail={order.salesPolicyDetail}
                  fallback={order.salesPolicy}
                  hint={order.salesPolicyDetail ? "签单预估 · 以放款商贷额结算" : undefined}
                />
              </div>
              <InfoGrid
                columns={3}
                items={[
                  {
                    label: "销售政策合计",
                    value: order.salesPolicyDetail
                      ? `${formatMoney(order.salesPolicyDetail.amount)} 元`
                      : "—",
                  },
                  { label: "政策快照", value: order.policySnapshot ?? "未生成" },
                  {
                    label: "预计返佣",
                    value: rebate === null ? "—" : `${formatMoney(rebate)} 元`,
                  },
                  { label: "是否有支出", value: order.costIncurred === false ? "无支出" : "有支出" },
                  { label: "成本金额", value: `${formatWan(order.costAmount ?? 0)} 元` },
                  {
                    label: "成本归属",
                    value: financeNo === "—" ? "未生成财务订单" : "单笔登记于按揭订单",
                    hint: financeNo === "—" ? undefined : "不计入本财务订单应收应付，不冲减余额",
                  },
                  { label: "财务订单", value: <span className="font-mono">{financeNo}</span>, full: true },
                  { label: "成本备注", value: order.costNote ?? "—", full: true },
                ]}
              />
              <p className="text-[12px] leading-[1.6] text-muted-foreground">
                预计返佣为签单政策预估，放款登记后按商贷放款额重算结算；成本金额单笔登记于按揭订单，不计入本财务订单应收应付、不冲减余额，可填负数表示补贴或冲减，不参与返佣计算。政策快照按签单日期锁定，最终以回款与归档结果结算。
              </p>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={5} title="客户信息" hint="敏感字段已脱敏" />
              <div className="grid gap-3 rounded-[8px] bg-surface-raised p-3 sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <p className="text-[12px] text-muted-foreground">主贷人</p>
                  <p className="mt-0.5 text-[13px] font-semibold text-foreground">{order.clientName}</p>
                </div>
                <div>
                  <p className="text-[12px] text-muted-foreground">证件号码</p>
                  <p className="mt-0.5 font-mono text-[12px] text-foreground">{order.clientIdCard}</p>
                </div>
                <div>
                  <p className="text-[12px] text-muted-foreground">婚姻 / 工作</p>
                  <p className="mt-0.5 text-[12px] text-foreground">
                    {order.clientMarriage} · {order.clientWork}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] text-muted-foreground">手机号码</p>
                  <p className="mt-0.5 font-mono text-[12px] text-foreground">{order.clientPhone}</p>
                </div>
              </div>
            </div>
          </OrderPanel>

        </div>

        <aside className="flex min-w-0 flex-col gap-3.5">
          <RailCard title="当前状态">
            <div className="space-y-0">
              <KV label="业务确认">
                {confirmStatus === "confirmed" ? (
                  <span className="text-pill-green-ink">
                    {approvalRejected ? "已确认 · 审批未通过" : "已确认"}
                  </span>
                ) : confirmStatus === "rejected" ? (
                  <span className="text-primary-text">已驳回 · 待修正</span>
                ) : approvalPassed || approvalRejected ? (
                  <span className="text-pill-amber-ink">待确认 · {order.sales}</span>
                ) : (
                  "未开始"
                )}
              </KV>
              <KV label="放款">
                {order.stage === "disbursed" || order.stage === "done"
                  ? `已放款 · ${order.disbursement?.date ?? "—"}`
                  : reassignmentPending
                    ? "改派审批中"
                    : approvalPassed
                      ? "待登记"
                      : "未开始"}
              </KV>
              <KV label="归档">
                {order.stage === "done"
                  ? "已归档"
                  : order.stage === "disbursed" && confirmStatus === "confirmed"
                    ? "可完结"
                    : order.stage === "disbursed"
                      ? "待业务确认"
                      : order.stage === "cancelled"
                        ? "订单已取消"
                        : "未归档"}
              </KV>
              <KV label="财务结算">
                {financeNo === "—"
                  ? "未生成"
                  : confirmStatus === "confirmed" && !approvalRejected
                    ? "已解锁"
                    : "锁定中"}
              </KV>
            </div>
            {canDisburse && canUpdate ? (
              <Link
                href={`/orders/${order.key}/disbursement`}
                className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-[6px] bg-primary text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                登记放款
              </Link>
            ) : null}
            {canComplete && canUpdate ? (
              <ActionButton className="mt-3 w-full" onClick={() => setCompleteOpen(true)}>
                完结订单
              </ActionButton>
            ) : null}
            <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">登记放款不依赖业务确认，业务确认仅阻塞归档、结算与绩效。</p>
          </RailCard>
          <OrderAttachmentsRail order={order} />

          <RailCard title="财务结算">
            <div className="space-y-0">
              <KV label="财务订单">
                <span className="font-mono">{financeNo}</span>
              </KV>
              <KV label="财务状态">
                {financeNo === "—"
                  ? "未生成"
                  : order.stage === "disbursed" || order.stage === "done"
                    ? "已放款 · 待回款"
                    : "已生成 · 待回款"}
              </KV>
            </div>
            <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">
              财务订单在签单确认后生成；回款与结算结果以财务模块为准。
            </p>
          </RailCard>

          <RailCard title="订单动态">
            <ol className="space-y-3">
              {order.timeline.map((item, index) => (
                <li key={`${item.at}-${item.title}-${index}`} className="relative flex gap-2.5">
                  {index < order.timeline.length - 1 ? (
                    <span aria-hidden="true" className="absolute top-4 left-[3px] h-[calc(100%+4px)] w-px bg-border" />
                  ) : null}
                  <span aria-hidden="true" className="mt-1 size-1.5 shrink-0 rounded-full bg-primary-border" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-medium text-foreground">{item.title}</p>
                    <p className="text-[12px] leading-[1.45] text-muted-foreground">{item.description}</p>
                  </div>
                  <span className="shrink-0 text-[12px] text-text-faint">{item.at}</span>
                </li>
              ))}
            </ol>
          </RailCard>

          <WarningBanner>订单、审批、放款与附件均来自订单服务；财务与绩效状态以服务端为准。</WarningBanner>
        </aside>
      </div>

      <OverlayPanel
        open={reassignOpen}
        onOpenChange={setReassignOpen}
        title="申请改派签单机构？"
        icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => setReassignOpen(false)}>
              取消
            </ActionButton>
            <ActionButton onClick={() => void submitReassign()} disabled={reassigning}>
              {reassigning ? "提交中…" : "提交改派申请"}
            </ActionButton>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <div className="space-y-1">
            <p className="text-[12px] text-muted-foreground">新签单机构 *</p>
            <BranchCombobox
              id="reassign-branch"
              ariaLabel="新签单机构"
              branches={reassignBranchOptions}
              value={targetBranch || null}
              onChange={(next) => {
                setTargetBranch(next ?? "");
                setTargetOfficer("");
              }}
            />
          </div>
          <div className="space-y-1">
            <p className="text-[12px] text-muted-foreground">新信贷员 *</p>
            <select
              className="h-9 w-full rounded-[8px] border border-border bg-card px-2 text-[12px]"
              value={targetOfficer}
              onChange={(event) => setTargetOfficer(event.target.value)}
            >
              <option value="">请选择新信贷员</option>
              {officers
                .filter((item) => String(item.branch_id) === targetBranch)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.phone}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-1">
            <p className="text-[12px] text-muted-foreground">改派原因 *</p>
            <textarea
              className="min-h-20 w-full rounded-[8px] border border-border bg-card px-2 py-2 text-[12px]"
              value={reason}
              maxLength={200}
              onChange={(event) => setReason(event.target.value)}
              placeholder="说明改派原因，提交后由跟单主管审批。"
            />
          </div>
          <KV label="订单编号">{orderNo}</KV>
          <KV label="当前机构">{order.bankFull ?? "—"}</KV>
          <KV label="当前状态">{phaseLabel(order)}</KV>
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-[8px] bg-pill-amber px-3 py-2.5 text-[12px] leading-[1.6] text-pill-amber-ink">
          <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            已签单订单改派需跟单主管审批；改派后需重新确认签单信息与成本，已生成订单编号不变。审批通过后原放款条件与业务确认状态将被重置。
          </span>
        </div>
      </OverlayPanel>

      <OverlayPanel
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="取消该订单？"
        icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
        submitting={cancelSubmission.submitting}
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => setCancelOpen(false)} disabled={cancelSubmission.submitting}>
              返回
            </ActionButton>
            <ActionButton onClick={() => void submitCancel()} disabled={cancelSubmission.submitting}>
              {cancelSubmission.submitting ? "取消中…" : "确认取消订单"}
            </ActionButton>
          </>
        }
      >
        <p className="text-[13px] leading-[1.7] text-muted-foreground">
          仅未签单确认的订单可取消；取消后订单进入终态，不能再派单、签单或登记审批。取消原因会展示在订单详情并写入事件与审计。
        </p>
        <div className="mt-3 space-y-1">
          <p className="text-[12px] text-muted-foreground">取消原因 *（2-200 字）</p>
          <textarea
            className="min-h-20 w-full rounded-[8px] border border-border bg-card px-2 py-2 text-[12px]"
            value={cancelReason}
            maxLength={200}
            onChange={(event) => setCancelReason(event.target.value)}
            placeholder="例如：客户取消办理、预约信息有误。"
          />
        </div>
      </OverlayPanel>

      <OverlayPanel
        open={completeOpen}
        onOpenChange={setCompleteOpen}
        title="完结该订单？"
        icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
        submitting={completeSubmission.submitting}
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => setCompleteOpen(false)} disabled={completeSubmission.submitting}>
              返回
            </ActionButton>
            <ActionButton onClick={() => void submitComplete()} disabled={completeSubmission.submitting}>
              {completeSubmission.submitting ? "完结中…" : "确认完结"}
            </ActionButton>
          </>
        }
      >
        <p className="text-[13px] leading-[1.7] text-muted-foreground">
          仅已放款且业务确认通过的订单可完结。完结后订单进入终态，不能再修改审批、放款、业务确认或上传附件。
        </p>
      </OverlayPanel>
    </div>
  );
}

function detailSteps(order: Order): StepperStep[] {
  const phase = orderPhase(order);
  const pendingReassignment = hasPendingReassignment(order);
  const confirm = order.businessConfirm ?? "pending";
  const early = phase === "dispatch" || phase === "sign" || phase === "cancelled";
  const afterApproval =
    phase === "approved_pending_confirm" ||
    phase === "approved_confirmed" ||
    phase === "approved_rejected" ||
    phase === "disbursed" ||
    phase === "done";
  const disbursed = phase === "disbursed" || phase === "done";
  const cancelled = phase === "cancelled";
  const dispatched = Boolean(order.bankFull || order.branch);

  let approvalHint = "待登记";
  if (phase === "approval_pending") approvalHint = "待登记结果";
  else if (phase === "approval_rejected") approvalHint = "审批未通过 · 待业务确认";
  else if (phase === "rejected_confirmed") approvalHint = "审批未通过 · 业务已确认";
  else if (phase === "rejected_biz_rejected") approvalHint = "审批未通过 · 业务确认驳回";
  else if (phase === "approved_pending_confirm") approvalHint = "已通过 · 待业务确认";
  else if (phase === "approved_confirmed") approvalHint = "已通过 · 业务已确认";
  else if (phase === "approved_rejected") approvalHint = "已通过 · 业务确认驳回";
  else if (disbursed) approvalHint = "已通过";

  let loanHint = "待审批";
  if (disbursed) loanHint = "已放款";
  else if (phase === "approval_rejected" || phase === "rejected_confirmed" || phase === "rejected_biz_rejected") {
    loanHint = "不可放款 · 待重新审批";
  } else if (afterApproval) loanHint = pendingReassignment ? "改派审批中" : "待登记放款";

  let archiveHint = "待处理";
  if (phase === "done") archiveHint = "已归档";
  else if (phase === "disbursed") archiveHint = confirm === "confirmed" ? "可完结" : "待业务确认";
  else if (phase === "cancelled") archiveHint = "订单已取消";
  else if (
    phase === "approval_rejected" ||
    phase === "rejected_confirmed" ||
    phase === "rejected_biz_rejected"
  ) {
    archiveHint = "审批未通过 · 锁定";
  }

  return [
    { label: "报单", hint: "预约已提交", state: "done" },
    {
      label: "派单",
      hint: cancelled
        ? dispatched
          ? "机构已分配"
          : "未派单 · 已取消"
        : phase === "dispatch"
          ? "待分配机构"
          : "机构已分配",
      state: cancelled ? (dispatched ? "done" : "on") : phase === "dispatch" ? "on" : "done",
    },
    {
      label: "签单确认",
      hint: cancelled
        ? dispatched
          ? "已取消"
          : "未开始"
        : phase === "sign"
          ? "待线下确认"
          : phase === "dispatch"
            ? "待派单"
            : "订单已成立",
      state: cancelled ? (dispatched ? "on" : "todo") : phase === "sign" ? "on" : early ? "todo" : "done",
    },
    { label: "贷款合同审批", hint: approvalHint, state: early ? "todo" : afterApproval ? "done" : "on" },
    { label: "放款", hint: loanHint, state: disbursed ? "done" : early ? "todo" : "on" },
    { label: "完结归档", hint: archiveHint, state: phase === "done" ? "done" : "todo" },
  ];
}

function BusinessConfirmCard({
  order,
  approved,
  canBusinessConfirm,
}: {
  order: Order;
  approved: number;
  canBusinessConfirm: boolean;
}) {
  const status = order.businessConfirm;
  const rejected = status === "rejected";
  const confirmed = status === "confirmed";
  const approvalRejected = order.approvalResult === "rejected";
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
  const diff = approvedCommercial - appliedCommercial;
  const approvedHint = secondaryLoanHint(approvalSplit, approved);

  return (
    <section
      className={cn(
        "rounded-[12px] border bg-card",
        confirmed ? "bg-pill-green" : "border-primary-border bg-danger-row",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-primary-border/60 px-[15px] py-3">
        <div>
          <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
            <span className={cn("flex size-4 items-center justify-center rounded-full text-[12px]", rejected ? "bg-primary-soft text-primary-text" : confirmed ? "bg-pill-green text-pill-green-ink" : "bg-primary-soft text-primary-text")}>
              {confirmed ? "✓" : "!"}
            </span>
            {confirmed
              ? approvalRejected
                ? "业务确认 · 已确认（审批未通过）"
                : "业务确认 · 已确认"
              : rejected
                ? "业务确认 · 已驳回"
                : "业务确认 · 待报单人复核"}
          </p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {confirmed
              ? approvalRejected
                ? "销售已确认审批未通过信息、成本金额与对接经纪人；归档、结算与绩效保持锁定。"
                : "销售已确认实际审批金额、放款条件、成本金额与对接经纪人。"
              : rejected
                ? "销售已驳回，等待跟单人修正后重新提交。"
                : `待 ${order.sales} 复核实际审批金额、放款条件、成本与对接经纪人`}
          </p>
        </div>
        <Pill tone={confirmed ? "green" : rejected ? "red" : "red"}>{confirmed ? "已确认" : rejected ? "已驳回" : "待确认"}</Pill>
      </div>
      <div className="grid gap-2 px-[15px] py-3 sm:grid-cols-3">
        <ReviewCell
          label={approvalRejected ? "审批商贷（未通过按 0）" : "实际审批商贷"}
          value={`${formatWan(approvalRejected ? 0 : approvedCommercial)} 万`}
          hint={
            approvalRejected
              ? `审批未通过 · 申请商贷 ${formatWan(appliedCommercial)} 万`
              : `${approvedHint} · 申请商贷 ${formatWan(appliedCommercial)} 万 · 商贷差额 ${diff > 0 ? "+" : ""}${formatWan(diff)} 万`
          }
          negative={!approvalRejected && diff < 0}
        />
        <ReviewCell
          label="放款条件"
          value={approvalRejected ? "—" : (order.approval?.condition ?? "—")}
          hint={approvalRejected ? "审批未通过，暂无放款条件" : "以银行批复为准"}
        />
        <ReviewCell label="成本金额" value={`${formatWan(order.costAmount ?? 0)} 元`} hint={order.costNote || "以实际发生为准"} />
      </div>
      <div className="mx-[15px] mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-3 py-2">
        <div>
          <p className="text-[12px] text-muted-foreground">对接经纪人</p>
          <p className="mt-0.5 text-[13px] font-semibold text-foreground">{order.agentId ? order.agentName || "—" : "待补充"}</p>
        </div>
        <p className="text-[12px] text-muted-foreground">
          {order.agentId ? order.contactPhone || "未维护电话" : "业务确认时由销售补充"}
        </p>
      </div>
      <div className="px-[15px] pb-3">
        <SalesPolicySummary detail={order.salesPolicyDetail} fallback={order.salesPolicy} />
      </div>
      <div className="mx-[15px] rounded-[8px] bg-pill-amber px-3 py-2 text-[12px] leading-[1.55] text-pill-amber-ink">
        {confirmed
          ? approvalRejected
            ? "审批未通过单确认后不解锁归档、结算与绩效；跟单人可重新登记审批，重新登记通过后须重新确认。"
            : "业务确认已确认，归档、结算与绩效已解锁。"
          : rejected
            ? "驳回后不取消订单、不阻塞放款；跟单人修正后重新提交，销售需再次确认。"
            : "业务确认未完成不阻塞放款，但会阻塞归档、结算与绩效；销售端仅展示银行简称、实际审批金额、放款条件、销售政策、成本与对接经纪人。"}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-[15px] py-2.5">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
          <span>销售可见：{bankName(order.bankShort)}</span>
          <span>实际商贷 {formatWan(approvedCommercial)} 万</span>
          <span>成本 {formatWan(order.costAmount ?? 0)} 元</span>
          <span>对接人 {order.agentId ? order.agentName || "—" : "待补充"}</span>
          {order.salesPolicyDetail ? <span>政策 {formatMoney(order.salesPolicyDetail.amount)} 元</span> : null}
        </div>
        <div className="flex gap-2">
          {canBusinessConfirm ? (
            <Link
              href={`/sales/orders/${order.key}`}
              className="inline-flex h-[34px] items-center rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              去业务确认
            </Link>
          ) : (
            <Link
              href={`/sales/orders/${order.key}`}
              className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              销售端预览
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

function ReviewCell({ label, value, hint, negative = false }: { label: string; value: string; hint: string; negative?: boolean }) {
  return (
    <div className="rounded-[8px] border border-border bg-card px-3 py-2.5">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-[16px] font-semibold", negative ? "text-primary-text" : "text-foreground")}>{value}</p>
      <p className={cn("mt-0.5 text-[12px]", negative ? "text-primary-text" : "text-muted-foreground")}>{hint}</p>
    </div>
  );
}
