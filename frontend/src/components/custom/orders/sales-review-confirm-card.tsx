"use client";

import { CheckCircle2, CircleAlert, ShieldCheck, XCircle } from "lucide-react";

import { AgentField } from "@/components/custom/orders/order-form-fields";
import { SalesPolicySummary } from "@/components/custom/orders/sales-policy-summary";
import { ReviewItem } from "@/components/custom/orders/sales-review-parts";
import { cn } from "@/lib/utils";
import { CONFIRM_LABELS, bankName, formatMoney, formatWan } from "@/lib/orders/presentation";
import type { AgentOption } from "@/lib/orders/store-options";
import type { BusinessConfirmStatus, Order } from "@/lib/orders/types";

export function SalesReviewConfirmCard({
  order,
  status,
  canConfirm,
  rejected,
  approvedCommercial,
  appliedCommercial,
  approvalHint,
  differenceLabel,
  condition,
  cost,
  agentLabel,
  agentPhone,
  showAgentEditor,
  agents,
  selectedAgentId,
  onSelectAgent,
  agentError,
  agentPlaceholder,
  submitting,
  agentsStatus,
  rosterEmptyLabel,
  staleAgent,
  onOpenConfirm,
  onOpenReject,
  onRevoke,
}: {
  order: Order;
  status: BusinessConfirmStatus;
  canConfirm: boolean;
  rejected: boolean;
  approvedCommercial: number;
  appliedCommercial: number;
  approvalHint: string;
  differenceLabel: string;
  condition: string;
  cost: number;
  agentLabel: string;
  agentPhone: string | undefined;
  showAgentEditor: boolean;
  agents: AgentOption[];
  selectedAgentId: number | null;
  onSelectAgent: (next: number | null) => void;
  agentError: string;
  agentPlaceholder: string;
  submitting: boolean;
  agentsStatus: "idle" | "loading" | "ready" | "error";
  rosterEmptyLabel: string;
  staleAgent: boolean;
  onOpenConfirm: () => void;
  onOpenReject: () => void;
  onRevoke: () => void | Promise<void>;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-[12px] border bg-card",
        status === "confirmed" ? "" : "border-primary-border",
      )}
    >
      <div
        className={cn(
          "flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3.5",
          status === "confirmed" ? "bg-pill-green" : "border-primary-border/70 bg-danger-row",
        )}
      >
        <div className="flex items-start gap-2.5">
          <span
            className={cn(
              "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full",
              status === "confirmed" ? "bg-pill-green text-pill-green-ink" : "bg-primary-soft text-primary-text",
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
            <h2 className="text-[14px] font-semibold text-foreground">
              {status === "pending"
                ? canConfirm
                  ? "请复核业务确认"
                  : "待报单人复核"
                : status === "confirmed"
                  ? "业务确认已确认"
                  : "业务确认已驳回"}
            </h2>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              {status === "pending"
                ? rejected
                  ? `待 ${order.sales} 复核审批未通过信息、成本与对接经纪人`
                  : `待 ${order.sales} 复核实际审批金额、放款条件、成本与对接经纪人`
                : status === "confirmed"
                  ? rejected
                    ? `已于 ${order.businessConfirmedAt ?? "—"} 确认 · 审批未通过，归档、结算与绩效保持锁定`
                    : `已于 ${order.businessConfirmedAt ?? "—"} 确认 · 归档、结算与绩效已解锁`
                  : "已驳回 · 等待跟单人修正后重新提交"}
            </p>
          </div>
        </div>
        <span
          className={cn(
            "inline-flex h-[19px] items-center gap-1 rounded-full px-1.5 text-[12px] font-medium",
            status === "confirmed" ? "bg-pill-green text-pill-green-ink" : "bg-primary-soft text-primary-text",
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
            hint={
              rejected
                ? `审批未通过 · 申请商贷 ${formatWan(appliedCommercial)} 万`
                : `${approvalHint} · 申请商贷 ${formatWan(appliedCommercial)} 万 · 商贷差额 ${differenceLabel} 万`
            }
          />
          <ReviewItem
            label="放款条件"
            value={condition}
            hint={
              rejected
                ? "审批未通过，暂无放款条件"
                : condition === "收件收据放款"
                  ? "放款前需补齐收件收据"
                  : "放款前需取得新产证"
            }
          />
          <ReviewItem label="成本金额" value={`${formatMoney(cost)} 元`} hint={order.costNote || "以实际发生为准"} />
        </div>
        <div className="mt-3 rounded-[8px] border border-border bg-surface-raised px-3 py-2.5">
          {showAgentEditor ? (
            <AgentField
              id="business-confirm-agent"
              required
              agents={agents}
              value={selectedAgentId}
              onChange={onSelectAgent}
              error={agentError}
              placeholder={agentPlaceholder}
              description="业务确认必填 · 签单确认未填时在此补充，确认后锁定"
              disabled={submitting}
            />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[12px] text-muted-foreground">对接经纪人</p>
                <p className="mt-0.5 text-[13px] font-semibold text-foreground">{agentLabel}</p>
              </div>
              <p className="text-[12px] text-muted-foreground">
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
            <p className="mt-1 text-[12px] text-destructive" role="alert">
              {agentError}
            </p>
          ) : null}
          {staleAgent ? (
            <p className="mt-1 text-[12px] text-destructive">原对接经纪人已停用或不在本门店，请重新选择。</p>
          ) : null}
          {agentsStatus === "error" && !agentError ? (
            <p className="mt-1 text-[12px] text-destructive">经纪人名册加载失败，请刷新页面重试。</p>
          ) : null}
          {agentsStatus === "ready" && agents.length === 0 && !agentError ? (
            <p className="mt-1 text-[12px] text-muted-foreground">
              {rosterEmptyLabel}，请先在「经纪人名册」添加。
            </p>
          ) : null}
        </div>
        <SalesPolicySummary className="mt-3" detail={order.salesPolicyDetail} fallback={order.salesPolicy} />
        {status === "rejected" ? (
          <div className="mt-3 rounded-[8px] border border-primary-border bg-danger-row px-3 py-2 text-[12px] leading-[1.55] text-primary-text">
            {rejected
              ? "已驳回：请跟单人重新登记审批或核对单据后重新提交。"
              : "已驳回：请跟单人核对银行批复金额、放款条件与成本后重新提交。"}
          </div>
        ) : null}
        <p className="mt-3 border-t border-divider-users pt-2.5 text-[12px] leading-[1.6] text-muted-foreground">
          {rejected
            ? "确认后成本金额与对接经纪人锁定；审批未通过单不解锁归档、结算与绩效，跟单人可重新登记审批，重新登记通过后须重新确认。"
            : "确认后实际审批金额、放款条件、成本金额与对接经纪人锁定，订单进入可归档、结算与绩效计算；驳回需说明原因，订单不会取消，放款登记不受影响。"}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider-users px-4 py-2.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck aria-hidden="true" className="size-3" />
            销售可见
          </span>
          <span>{bankName(order.bankShort)}</span>
          <span>·</span>
          <span>实际审批商贷 {formatWan(approvedCommercial)} 万</span>
          <span>·</span>
          <span>成本 {formatMoney(cost)} 元</span>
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
                onClick={onOpenReject}
                className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                驳回
              </button>
              <button
                type="button"
                onClick={onOpenConfirm}
                className="inline-flex h-[30px] items-center rounded-[6px] bg-primary px-2.5 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                确认无误
              </button>
            </>
          ) : status === "rejected" && canConfirm ? (
            <button
              type="button"
              onClick={() => void onRevoke()}
              disabled={submitting}
              className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submitting ? "撤销中…" : "撤销驳回"}
            </button>
          ) : status === "rejected" ? (
            <span className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-muted-foreground">
              已驳回 · 等待跟单人修正
            </span>
          ) : status === "confirmed" ? (
            <span className="inline-flex h-[30px] items-center gap-1 rounded-[6px] bg-pill-green px-2.5 text-[12px] font-semibold text-pill-green-ink">
              <CheckCircle2 aria-hidden="true" className="size-3" />
              已确认 ·{" "}
              {rejected
                ? "审批未通过 · 待重新登记"
                : order.stage === "done"
                  ? "已完结"
                  : order.stage === "disbursed"
                    ? "已放款"
                    : "待放款"}
            </span>
          ) : (
            // 无 order.appointment.update 的只读角色：待确认不得渲染成「已确认」。
            <span className="inline-flex h-[30px] items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-muted-foreground">
              待确认 · 无确认权限
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
