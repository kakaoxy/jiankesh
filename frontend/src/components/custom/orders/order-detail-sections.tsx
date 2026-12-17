"use client";

import Link from "next/link";

import { ActionButton } from "@/components/custom/action-button";
import { OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { SalesPolicyTags } from "@/components/custom/orders/sales-policy-tags";
import { TransferMaintenanceEntry } from "@/components/custom/orders/transfer-maintenance-entry";
import {
  InfoGrid,
  KV,
  OrderPanel,
  Pill,
  RailCard,
  SectionTitle,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { bankBranchLabel, formatMoney, formatWan } from "@/lib/orders/presentation";
import { hasPendingReassignment } from "@/lib/orders/lifecycle";
import type { BusinessConfirmStatus, Order } from "@/lib/orders/types";

export function OrderDetailMainPanels({
  order,
  orderNo,
  financeNo,
  approvedCommercial,
  approvedHint,
  disbursedCommercial,
  disbursedHint,
  appliedCommercial,
  appliedHint,
  downPayment,
  rebate,
  canUpdate,
  canRequestReassign,
  canReviewReassign,
  reviewingId,
  onOpenReassign,
  onReviewReassign,
  onRefresh,
}: {
  order: Order;
  orderNo: string;
  financeNo: string;
  approvedCommercial: number | undefined;
  approvedHint: string;
  disbursedCommercial: number | undefined;
  disbursedHint: string;
  appliedCommercial: number | undefined;
  appliedHint: string;
  downPayment: number | null;
  rebate: number | null;
  canUpdate: boolean;
  canRequestReassign: boolean;
  canReviewReassign: boolean;
  reviewingId: number | null;
  onOpenReassign: () => void | Promise<void>;
  onReviewReassign: (id: number, approve: boolean) => void | Promise<void>;
  onRefresh: () => Promise<Order | undefined>;
}) {
  const approvalPassed = order.approvalResult === "approved";
  const approvalRejected = order.approvalResult === "rejected";
  const reassignmentPending = hasPendingReassignment(order);

  return (
    <>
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
          <TransferMaintenanceEntry order={order} canUpdate={canUpdate} onRefresh={onRefresh} />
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
                onClick={() => void onOpenReassign()}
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
                          onClick={() => void onReviewReassign(item.id, true)}
                        >
                          通过改派
                        </ActionButton>
                        <ActionButton
                          variant="secondary"
                          disabled={reviewingId !== null}
                          onClick={() => void onReviewReassign(item.id, false)}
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
              { label: "成本金额", value: `${formatMoney(order.costAmount ?? 0)} 元` },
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
    </>
  );
}

export function OrderDetailAside({
  order,
  financeNo,
  confirmStatus,
  approvalPassed,
  approvalRejected,
  reassignmentPending,
  canDisburse,
  canUpdate,
  canComplete,
  onOpenComplete,
}: {
  order: Order;
  financeNo: string;
  confirmStatus: BusinessConfirmStatus;
  approvalPassed: boolean;
  approvalRejected: boolean;
  reassignmentPending: boolean;
  canDisburse: boolean;
  canUpdate: boolean;
  canComplete: boolean;
  onOpenComplete: () => void;
}) {
  return (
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
          <ActionButton className="mt-3 w-full" onClick={onOpenComplete}>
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
  );
}
